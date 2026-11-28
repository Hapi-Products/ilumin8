const { randomUUID } = require('node:crypto');
const { SaxesParser } = require('saxes');

const origin = 'https://www.resursecrestine.ro';
const songId = /^\d{1,12}$/;
const songSlug = /^[\p{L}\p{M}\p{N}_-]{1,250}$/u;
const maxBytes = 1024 * 1024;
const invalidSong = 'Could not read this song from Resurse Creștine.';
const labels = { V: 'Verse', C: 'Chorus', B: 'Bridge', P: 'Pre-Chorus', T: 'Tag' };

function validMatch(match) {
  return typeof match?.id === 'string' && songId.test(match.id) &&
    typeof match.slug === 'string' && songSlug.test(match.slug);
}

async function requestText(url, request) {
  const response = await request(url, { signal: AbortSignal.timeout(10000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('Resurse Creștine is unavailable. Try again in a moment.');
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new Error('The Resurse Creștine response is too large.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, bytes).toString('utf8');
}

async function searchSongs(query, request = fetch) {
  if (typeof query !== 'string' || query.trim().length < 2 || query.length > 200) {
    throw new Error('Enter a song title with at least two characters.');
  }
  const url = new URL('/web-api-search', origin);
  url.search = new URLSearchParams({
    search_text: query.trim(), search_in: '2', search_by: 'filtru-titlu', output: 'json2'
  });
  const { Results } = JSON.parse(await requestText(url, request)) ?? {};
  if (!Array.isArray(Results)) throw new Error('Could not read results from Resurse Creștine.');
  const songs = new Map();
  for (const result of Results) {
    const slug = result?.title_slug;
    if (result?.kind !== 'text' || result.slug !== 'cantece' || !validMatch({ id: result.id, slug }) ||
        typeof result.title !== 'string' || !result.title.trim() || songs.has(result.id)) continue;
    songs.set(result.id, { id: result.id, slug, title: result.title.trim().slice(0, 200),
      author: typeof result.author === 'string' ? result.author.trim().slice(0, 200) : '' });
    if (songs.size === 20) break;
  }
  return [...songs.values()];
}

function openSongFields(xml) {
  const fields = { title: '', author: '', copyright: '', presentation: '', lyrics: '' };
  const parser = new SaxesParser();
  const path = [];
  let hasSong = false;
  parser.on('doctype', () => { throw new Error(invalidSong); });
  parser.on('opentag', tag => {
    path.push(tag.name);
    if (path.length === 1) hasSong = tag.name === 'song';
  });
  parser.on('closetag', () => path.pop());
  const append = value => {
    if (path.length === 2 && hasSong && Object.hasOwn(fields, path[1])) fields[path[1]] += value;
  };
  parser.on('text', append);
  parser.on('cdata', append);
  try { parser.write(xml).close(); } catch { throw new Error(invalidSong); }
  if (!hasSong || !fields.title.trim() || !fields.lyrics.trim()) throw new Error(invalidSong);
  return fields;
}

function sectionKey(value) {
  return /^\d+$/.test(value) ? 'V' + value : value.toUpperCase();
}

function songSections(lyrics) {
  const sections = new Map();
  let key = '';
  let lines = [];
  function flush() {
    const parts = lines.join('\n').split('||').map(part => part.replaceAll('|', '\n').trim()).filter(Boolean);
    lines = [];
    if (!parts.length) return;
    const code = key || 'V1';
    if (sections.has(code)) throw new Error(invalidSong);
    const label = /^([VCBPT])(\d*)$/.exec(code);
    const name = label ? labels[label[1]] + (label[2] || label[1] === 'V' ? ' ' + (label[2] || '1') : '') : code;
    sections.set(code, parts.map((text, index) => ({
      id: randomUUID(), label: index ? name + ' (' + (index + 1) + ')' : name, text
    })));
  }
  for (const line of lyrics.split(/\r?\n/)) {
    const heading = /^\s*\[([^\]\r\n]{1,80})\]\s*$/.exec(line);
    if (heading) {
      flush();
      key = sectionKey(heading[1].trim());
    } else if (!/^[.;#]/.test(line.trimStart())) {
      lines.push(line.trim());
    }
  }
  flush();
  return sections;
}

async function getSong(match, request = fetch) {
  if (!validMatch(match)) throw new Error('Choose a song from the Resurse Creștine results.');
  const url = new URL('/cantece/opensong/' + match.id, origin);
  const fields = openSongFields(await requestText(url, request));
  const sections = songSections(fields.lyrics);
  const slides = [...sections.values()].flat();
  const sequence = fields.presentation.trim();
  const keys = sequence ? sequence.split(/\s+/).map(sectionKey) : [...sections.keys()];
  const order = keys.flatMap(key => {
    const section = sections.get(key);
    if (!section) throw new Error(invalidSong);
    return section.map(slide => slide.id);
  });
  if (!slides.length || slides.length > 150 || order.length > 250 || slides.some(slide => slide.text.length > 18000)) {
    throw new Error(invalidSong);
  }
  const author = fields.author.trim().slice(0, 200);
  return {
    id: randomUUID(), kind: 'song', language: 'ro', title: fields.title.trim().slice(0, 200), author, tags: '',
    source: { provider: 'resurse-crestine', url: origin + '/cantece/' + match.id + '/' + encodeURIComponent(match.slug),
      author, copyright: fields.copyright.trim().slice(0, 500) },
    slides, order
  };
}

module.exports = { searchSongs, getSong };
