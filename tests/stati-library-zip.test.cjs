const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const JSZip = require('jszip');
const { readStatiLibraryZip, importStatiLibrary } = require('../app/stati-library-zip.cjs');

test('read Stați song data without extracting originals, verify the checksum and import once', async t => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'ilumin8-zip-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'songs.zip');
  const slides = [{ id: 'verse', label: 'Verse', text: 'Synthetic lyrics' }];
  const song = { title: 'Test song', language: 'en', slides, order: ['verse'] };
  const data = Buffer.from(JSON.stringify([song]));
  const hash = createHash('sha256').update(data).digest('hex');
  const zip = new JSZip();
  zip.file('originals/Song.pro', 'original to keep in archive');
  zip.file('songs.json', data);
  const report = {
    format: 'stati-ilumin8-library', version: 1,
    songs: { path: 'songs.json', count: 1, bytes: data.length, sha256: hash },
  };
  zip.file('migration-report.json', JSON.stringify(report));
  await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer' }));
  const input = await readStatiLibraryZip(file);
  assert.deepEqual(input.songs, [{ ...song, kind: 'song' }]);
  assert.deepEqual(await fs.readdir(temp), ['songs.zip']);

  const settings = new Map();
  const store = {
    transaction: callback => callback(),
    readSetting: key => settings.get(key),
    writeSetting: (key, value) => settings.set(key, value),
    saveItem: value => value,
  };
  assert.equal(importStatiLibrary(store, input).length, 1);
  assert.throws(() => importStatiLibrary(store, input), /already been imported/);
  report.songs.sha256 = '0'.repeat(64);
  zip.file('migration-report.json', JSON.stringify(report));
  await fs.writeFile(file, await zip.generateAsync({ type: 'nodebuffer' }));
  await assert.rejects(readStatiLibraryZip(file), /checksum/);
});
