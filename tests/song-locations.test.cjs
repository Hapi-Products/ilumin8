const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { songFolderChoices, songsDirectory } = require('../app/song-locations.cjs');

test('finds device-connected iCloud Drive and Microsoft OneDrive folders', t => {
  const root = mkdtempSync(join(tmpdir(), 'ilumin8-locations-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const icloud = join(root, 'Library', 'Mobile Documents', 'com~apple~CloudDocs');
  const work = join(root, 'OneDrive - Church');
  const personal = join(root, 'OneDrive');
  for (const folder of [icloud, work, personal]) mkdirSync(folder, { recursive: true });
  assert.deepEqual(songFolderChoices(root, 'darwin'), [{ id: 'icloud', provider: 'iCloud Drive', label: 'iCloud Drive', root: icloud }]);
  assert.deepEqual(songFolderChoices(root, 'win32', { OneDrive: personal, OneDriveConsumer: personal, OneDriveCommercial: work }).map(choice => choice.root), [personal, work]);
  assert.deepEqual(songFolderChoices(root, 'linux'), []);
});

test('recognizes an existing Ilumin8 Songs folder without nesting another one', () => {
  const root = join(tmpdir(), 'OneDrive');
  const expected = join(root, 'Ilumin8', 'Songs');
  assert.equal(songsDirectory(root), expected);
  assert.equal(songsDirectory(join(root, 'Ilumin8')), expected);
  assert.equal(songsDirectory(expected), expected);
});
