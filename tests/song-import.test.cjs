const assert = require('node:assert/strict');
const { mkdir, mkdtemp, readFile, readdir, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { test } = require('node:test');
const { Store } = require('../app/core.cjs');

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'ilumin8-song-import-'));
  const folder = join(directory, 'drop songs');
  await mkdir(folder);
  const store = new Store(join(directory, 'workspace.sqlite'));
  t.after(async () => { store.db.close(); await rm(directory, { recursive: true, force: true }); });
  return { folder, store };
}

test('a scanned song becomes a slide draft without saving to the library', async t => {
  const { store } = await fixture(t);
  const { scannedSong } = require('../app/song-import.cjs');
  const draft = scannedSong('Refren:\nSlavă Ție\n\nStrofa 1:\nEl este bun', '/path/Slava.PNG', 'ro');
  assert.equal(draft.title, 'Slava');
  assert.deepEqual(draft.slides.map(({ label, text }) => [label, text]), [['Refren', 'Slavă Ție'], ['Strofa 1', 'El este bun']]);
  assert.equal(store.items('Slava', 'song').length, 0);
});

test('the bundled OCR models turn image lyrics into an editable desktop draft', async () => {
  const { createCanvas } = require('@napi-rs/canvas');
  const { parseSongFile } = require('../app/song-import.cjs');
  const image = createCanvas(1000, 360);
  const context = image.getContext('2d');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, image.width, image.height);
  context.font = '48px sans-serif';
  context.fillStyle = '#000';
  context.fillText('Verse 1:', 65, 90);
  context.fillText('A joyful song is rising', 65, 185);
  context.fillText('We sing with thankful hearts', 65, 280);
  const result = await parseSongFile('Workshop song.png', image.toBuffer('image/png'), 'en');
  assert.equal(result.draft.title, 'Workshop song');
  assert.match(result.draft.slides[0].text, /A joyful song is rising/);
});

test('a watched folder imports stable files once and preserves successful originals', async t => {
  const { folder, store } = await fixture(t);
  const { SongInbox } = require('../app/song-inbox.cjs');
  const filename = join(folder, 'New worship song.txt');
  const lyrics = 'A new song for this day';
  await writeFile(filename, lyrics);
  const inbox = new SongInbox(store);
  await inbox.connect(folder);
  assert.deepEqual((await inbox.scan('en', '')).imported, []);
  const result = await inbox.scan('en', '');
  assert.equal(result.imported.length, 1);
  assert.equal(result.imported[0].slides[0].text, lyrics);
  assert.equal(await readFile(filename, 'utf8'), lyrics);
  const reopened = new SongInbox(store);
  await reopened.scan('en', '');
  assert.deepEqual((await reopened.scan('en', '')).imported, []);
  assert.equal(store.items('New worship song', 'song').length, 1);
});

test('a filename marker replaces one title without changing its ID or scheduled copy', async t => {
  const { folder, store } = await fixture(t);
  const { SongInbox } = require('../app/song-inbox.cjs');
  const song = store.saveItem({ title: 'Only This Song', kind: 'song', slides: [{ label: 'Verse 1', text: 'Old words' }] });
  const active = store.getSchedule('sunday');
  const scheduled = store.saveSchedule({ ...active, entries: [...active.entries, { item: song }] });
  await writeFile(join(folder, 'Only This Song - NV.txt'), 'New words');
  await writeFile(join(folder, 'Never import this without marker.txt'), 'Unmarked lyrics');
  const inbox = new SongInbox(store);
  await inbox.connect(folder);
  await inbox.scan('en', 'NV');
  const result = await inbox.scan('en', 'NV');
  assert.equal(result.imported.length, 1);
  assert.equal(result.replaced, 1);
  assert.equal(result.skipped, 1);
  assert.equal(result.imported[0].id, song.id);
  assert.equal(result.imported[0].title, 'Only This Song');
  assert.equal(store.items('Only This Song', 'song')[0].slides[0].text, 'New words');
  assert.equal(store.getSchedule(scheduled.id).entries.at(-1).item.slides[0].text, 'Old words');
  assert.equal(await readFile(join(folder, 'Never import this without marker.txt'), 'utf8'), 'Unmarked lyrics');
});

test('an incompatible file is moved without overwriting an earlier original', async t => {
  const { folder, store } = await fixture(t);
  const { SongInbox } = require('../app/song-inbox.cjs');
  const incompatible = join(folder, 'Incompatible Files');
  await mkdir(incompatible);
  await writeFile(join(incompatible, 'Set.bin'), 'Previously preserved');
  await writeFile(join(folder, 'Set.bin'), 'A new incompatible file');
  const inbox = new SongInbox(store);
  await inbox.connect(folder);
  await inbox.scan('en', '');
  assert.equal((await inbox.scan('en', '')).incompatible, 1);
  assert.deepEqual((await readdir(incompatible)).sort(), ['Set (2).bin', 'Set.bin']);
  assert.equal(await readFile(join(incompatible, 'Set.bin'), 'utf8'), 'Previously preserved');
  assert.equal(await readFile(join(incompatible, 'Set (2).bin'), 'utf8'), 'A new incompatible file');
  assert.deepEqual(await readdir(folder), ['Incompatible Files']);
});
