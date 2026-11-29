const { constants } = require('node:fs');
const { open } = require('node:fs/promises');
const { basename, extname } = require('node:path');
const { validateItem } = require('./core.cjs');

const textExtensions = ['txt', 'json'];
const scanExtensions = ['jpeg', 'jpg', 'png', 'pdf'];
const songExtensions = [...textExtensions, ...scanExtensions];
const legacyFileLimit = 4 * 1024 * 1024;
const scanFileLimit = 12_000_000;

function importSongText(source, filename, language) {
  const sections = [];
  let label = 'Verse 1';
  let lines = [];
  function flush() {
    if (lines.some(line => line.trim())) sections.push({ label, text: lines.join('\n').trim() });
    lines = [];
  }
  for (const line of source.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const header = /^\s*\[(.+)]\s*$/.exec(line) ??
      /^\s*((?:verse|chorus|bridge|refrain|strof[ăa]|refren|punte)(?:\s+\d+)?)\s*:?\s*$/iu.exec(line);
    if (header) { flush(); label = header[1]; }
    else lines.push(line);
  }
  flush();
  const title = basename(filename, extname(filename)).trim().slice(0, 200);
  return { title, kind: 'song', language, slides: sections };
}

function scannedSong(source, filename, language) {
  const song = importSongText(source, filename, language);
  if (!/\p{L}{2}/u.test(song.slides.map(slide => slide.text).join(' '))) {
    throw new Error('No lyrics were readable. Try a clearer scan.');
  }
  return validateItem(song);
}

async function readSongFile(path, { noSymlinks = false } = {}) {
  const extension = extname(path).slice(1).toLowerCase();
  const limit = scanExtensions.includes(extension) ? scanFileLimit : legacyFileLimit;
  const file = await open(path, constants.O_RDONLY | (noSymlinks ? constants.O_NOFOLLOW ?? 0 : 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) return null;
    const bytes = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    if (offset !== info.size) throw new Error('The file changed while being read.');
    return bytes.subarray(0, offset);
  } finally { await file.close(); }
}

async function parseSongFile(path, bytes, language) {
  const extension = extname(path).slice(1).toLowerCase();
  if (!songExtensions.includes(extension)) throw new Error('Choose a text, JSON, JPEG, PNG, or PDF song file.');
  if (!bytes) throw new Error('The selected song file exceeds the size limit.');
  if (scanExtensions.includes(extension)) {
    const { recognizeSongFile } = require('./song-scan.cjs');
    return { draft: scannedSong(await recognizeSongFile(bytes, extension), path, language), songs: [] };
  }
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const data = extension === 'json' ? JSON.parse(source) : importSongText(source, path, language);
  const values = Array.isArray(data) ? data : [data];
  if (!values.length || values.length > 500) throw new Error('Import between 1 and 500 songs at a time.');
  const songs = values.map(song => validateItem({ ...song, id: undefined, kind: 'song' }));
  return { songs };
}

module.exports = { parseSongFile, readSongFile, scannedSong, songExtensions };
