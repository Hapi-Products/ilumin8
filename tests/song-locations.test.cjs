const assert = require('node:assert/strict');
const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = require('node:fs');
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

test('finds mounted Google Drive and configured Dropbox folders', t => {
  const home = mkdtempSync(join(tmpdir(), 'ilumin8-provider-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const drive = join(home, 'Library', 'CloudStorage', 'GoogleDrive-operator@example.test', 'My Drive');
  const dropbox = join(home, 'Church files');
  const config = join(home, 'AppData', 'Dropbox');
  for (const folder of [drive, dropbox, config, join(home, '.dropbox')]) mkdirSync(folder, { recursive: true });
  const account = JSON.stringify({ business: { path: dropbox, host: 123, subscription_type: 'Business' } });
  writeFileSync(join(home, '.dropbox', 'info.json'), account);
  writeFileSync(join(config, 'info.json'), account);
  assert.deepEqual(songFolderChoices(home, 'darwin').map(({ provider, root }) => [provider, root]), [
    ['Google Drive', drive], ['Dropbox', dropbox]
  ]);
  assert.deepEqual(songFolderChoices(home, 'win32', { APPDATA: join(home, 'AppData') }).map(({ provider, root }) => [provider, root]), [
    ['Dropbox', dropbox]
  ]);
});
