import type { Item, Slide } from '../shared/contracts';

const header = /^\s*\[(.+)\]\s*$/u;
const namedHeader = /^\s*((?:verse|chorus|bridge|refrain|pre-chorus|tag|strof[ăa]|refren|punte)(?:\s+\d+)?)\s*:\s*$/iu;
const escaped = /^\s*\\/;

function sectionLabel(line: string) {
  return (header.exec(line) ?? namedHeader.exec(line))?.[1].trim();
}

export function formatSongText(slides: Slide[]) {
  return slides.map(slide => {
    const lyrics = slide.text.split('\n').map(line => sectionLabel(line) || escaped.test(line) ? '\\' + line : line);
    return '[' + slide.label + ']\n' + lyrics.join('\n');
  }).join('\n\n');
}

export function applySongText(song: Pick<Item, 'slides' | 'order'>, value: string): Pick<Item, 'slides' | 'order'> {
  const text = value.replace(/\r\n?/g, '\n');
  if (text === formatSongText(song.slides)) return song;
  const lines = text.split('\n');
  const parts: Pick<Slide, 'label' | 'text'>[] = [];
  if (lines.some(sectionLabel)) {
    let label = '';
    let lyrics: string[] = [];
    function flush() {
      const text = lyrics.join('\n').trim();
      if (label || text) parts.push({ label: label || 'Verse 1', text });
      lyrics = [];
    }
    for (const line of lines) {
      const name = sectionLabel(line);
      if (name) { flush(); label = name; }
      else lyrics.push(line.startsWith('\\') ? line.slice(1) : line);
    }
    flush();
  } else {
    for (const stanza of text.trim().split(/\n[ \t]*\n+/).filter(Boolean)) {
      parts.push({ label: 'Verse ' + (parts.length + 1), text: stanza.trim() });
    }
  }
  const unused = new Set(song.slides);
  const matches: (Slide | undefined)[] = parts.map(() => undefined);
  // Reserve existing labels before matching renamed or newly inserted sections.
  for (const same of [
    (slide: Slide, part: typeof parts[number]) => slide.label === part.label && slide.text.trim() === part.text,
    (slide: Slide, part: typeof parts[number]) => slide.label === part.label,
    (slide: Slide, part: typeof parts[number]) => Boolean(part.text) && slide.text.trim() === part.text
  ]) {
    for (const [index, part] of parts.entries()) {
      if (matches[index]) continue;
      const slide = [...unused].find(candidate => same(candidate, part));
      if (slide) { matches[index] = slide; unused.delete(slide); }
    }
  }
  const slides = parts.map((part, index) => {
    const slide = matches[index];
    return { ...(slide ?? { id: crypto.randomUUID() }), ...part, text: slide?.text.trim() === part.text ? slide.text : part.text };
  });
  const order = song.order.filter(id => slides.some(slide => slide.id === id));
  if (song.order.length) {
    for (const [index, slide] of slides.entries()) {
      if (!matches[index]) order.push(slide.id);
    }
  }
  return { slides, order };
}
