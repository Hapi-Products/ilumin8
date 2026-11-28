const { createHash } = require('node:crypto');
const { createReadStream } = require('node:fs');
const { lstat, readdir, mkdir } = require('node:fs/promises');
const { basename, extname, join } = require('node:path');

function withDefaultBackground(deck, settings) {
  if (!settings.backgroundId) return deck;
  return {
    ...deck,
    slides: deck.slides.map(slide => slide.backgroundId !== undefined ? slide : {
      ...slide, backgroundId: settings.backgroundId, backgroundType: settings.backgroundType ?? 'image'
    })
  };
}

async function wallpaperFolder(path) {
  await mkdir(path, { recursive: true });
  if (!(await lstat(path)).isDirectory()) throw new Error('The Wallpapers location must be a regular folder.');
  return path;
}

async function wallpaperPaths(folder, supported) {
  const entries = await readdir(await wallpaperFolder(folder), { withFileTypes: true });
  return entries.filter(entry => entry.isFile() && supported(entry.name))
    .sort((first, second) => first.name.localeCompare(second.name))
    .map(entry => join(folder, entry.name));
}

async function wallpaperKey(path, limit) {
  const file = await lstat(path);
  if (!file.isFile() || file.size <= 0 || file.size > limit) {
    throw new Error('Choose a supported media file under 512 MB.');
  }
  const hash = createHash('sha256');
  let read = 0;
  for await (const chunk of createReadStream(path)) {
    read += chunk.length;
    if (read > limit) throw new Error('Choose a supported media file under 512 MB.');
    hash.update(chunk);
  }
  if (read !== file.size) throw new Error(basename(path) + ' changed while it was being imported.');
  return extname(path).toLowerCase() + ':' + hash.digest('hex');
}

module.exports = { wallpaperFolder, wallpaperPaths, wallpaperKey, withDefaultBackground };
