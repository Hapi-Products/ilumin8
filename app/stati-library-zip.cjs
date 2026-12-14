const fs = require('node:fs/promises');
const { createHash } = require('node:crypto');
const JSZip = require('jszip');
const { Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');

const MAX_ZIP = 300 * 1024 * 1024;
const MAX_REPORT = 12 * 1024 * 1024;
const MAX_SONGS = 20 * 1024 * 1024;

async function readEntry(zip, name, maxBytes) {
  const entry = zip.file(name);
  if (!entry || entry.unsafeOriginalName !== name) throw Error('The ZIP is missing a required Stați file.');
  const chunks = [];
  let total = 0;
  await pipeline(entry.nodeStream('nodebuffer'), new Writable({
    write(chunk, _encoding, done) {
      total += chunk.length;
      if (total > maxBytes) return done(Error('The Stați ZIP exceeds the import limit.'));
      chunks.push(chunk);
      done();
    },
  }));
  return Buffer.concat(chunks, total);
}

async function readStatiLibraryZip(path) {
  const file = await fs.open(path, 'r');
  let bytes;
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size < 22 || stat.size > MAX_ZIP) throw Error('Choose a Stați library ZIP under 300 MB.');
    bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const result = await file.read(bytes, offset, bytes.length - offset, offset);
      if (!result.bytesRead) throw Error('The ZIP changed while it was being read.');
      offset += result.bytesRead;
    }
  } finally {
    await file.close();
  }
  let archive;
  try {
    archive = await JSZip.loadAsync(bytes);
  } catch {
    throw Error('The selected file is not a readable ZIP.');
  }
  const manifest = JSON.parse(await readEntry(archive, 'migration-report.json', MAX_REPORT));
  const metadata = manifest?.songs;
  if (manifest?.format !== 'stati-ilumin8-library' || manifest.version !== 1 ||
      metadata?.path !== 'songs.json' || !Number.isInteger(metadata.count) || metadata.count < 0 || metadata.count > 500 ||
      !Number.isInteger(metadata.bytes) || metadata.bytes < 2 || metadata.bytes > MAX_SONGS ||
      typeof metadata.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(metadata.sha256)) {
    throw Error('This ZIP does not use the supported Stați library format.');
  }
  const data = await readEntry(archive, 'songs.json', metadata.bytes);
  const digest = createHash('sha256').update(data).digest('hex');
  if (data.length !== metadata.bytes || digest !== metadata.sha256) throw Error('The song data did not match the ZIP checksum.');
  const songs = JSON.parse(data);
  if (!Array.isArray(songs) || songs.length !== metadata.count) throw Error('Invalid song list in the Stați ZIP.');
  if (!songs.length) throw Error('This ZIP contains only originals. Open migration-report.json to see which presentations need manual conversion.');
  // Use only the text-song fields. Original files are never extracted or opened by Ilumin8.
  return { digest, songs: songs.map(song => ({
    title: song?.title, language: song?.language, slides: Array.isArray(song?.slides) ? song.slides.map(slide => ({
      id: slide?.id, label: slide?.label, text: slide?.text,
    })) : undefined, order: song?.order, kind: 'song',
  })) };
}

function importStatiLibrary(store, { digest, songs }) {
  const receipt = 'stati-library-import-' + digest;
  return store.transaction(() => {
    if (store.readSetting(receipt)) throw Error('These songs have already been imported from a Stați ZIP.');
    const values = songs.map(song => store.saveItem(song));
    store.writeSetting(receipt, true);
    return values;
  });
}

module.exports = { readStatiLibraryZip, importStatiLibrary };
