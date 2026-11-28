const { test } = require('node:test');
const assert = require('node:assert/strict');
const { copyFile, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Store } = require('../app/core.cjs');
const { SongFolder } = require('../app/song-folder.cjs');

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'ilumin8-songs-'));
  const storeA = new Store(join(root, 'a.sqlite'));
  const storeB = new Store(join(root, 'b.sqlite'));
  const a = new SongFolder(storeA), b = new SongFolder(storeB);
  t.after(async () => {
    storeA.close();
    storeB.close();
    await rm(root, { recursive: true, force: true });
  });
  const first = join(root, 'Songs A'), second = join(root, 'Songs B');
  await mkdir(first);
  await mkdir(second);
  return { root, a, b, first, second, storeA, storeB };
}

function put(store, id, text, title = 'Cântare de test') {
  return store.saveItem({ id, title, kind: 'song', language: 'ro', slides: [{ id: 'verse', label: 'Verse', text }] });
}

async function transfer(from, to) {
  for (const name of await readdir(from)) {
    if (name.endsWith('.ilumin8-song.json')) await copyFile(join(from, name), join(to, name));
  }
}

function verses(store, query = 'Cântare de test') {
  return store.items(query, 'song').map(song => song.slides[0].text).sort();
}

test('syncs a readable song to another workspace, including edits after a connector restart', async t => {
  const { a, b, first, second, storeA, storeB } = await fixture(t);
  const song = put(storeA, 'shared-song', 'First verse');
  await a.attach(first);
  const filename = (await readdir(first)).find(name => name.startsWith('Cantare-de-test--'));
  assert.ok(filename);
  const file = JSON.parse(await readFile(join(first, filename), 'utf8'));
  assert.equal(file.title, song.title);
  assert.equal(file.slides[0].text, 'First verse');
  assert.equal(a.status().ready, true);
  assert.ok(Date.parse(a.status().lastCheckedAt) > 0);
  await transfer(first, second);
  await b.attach(second);
  assert.deepEqual(verses(storeB), ['First verse']);
  assert.ok(b.status().generation > 0);
  const before = b.status().generation;
  await b.refresh();
  assert.equal(b.status().generation, before);
  put(storeA, 'shared-song', 'Updated after offline edit');
  await new SongFolder(storeA).refresh();
  await transfer(first, second);
  await b.refresh();
  assert.deepEqual(verses(storeB), ['Updated after offline edit']);
});

test('independent replicas preserve concurrent edits and independent same-ID songs', async t => {
  const { a, b, first, second, storeA, storeB } = await fixture(t);
  put(storeA, 'shared-song', 'Base');
  await a.attach(first);
  await transfer(first, second);
  put(storeB, 'shared-song', 'Different local song with same ID');
  await b.attach(second);
  assert.deepEqual(verses(storeB), ['Base', 'Different local song with same ID']);
  await transfer(second, first);
  await a.refresh();
  assert.deepEqual(verses(storeA), verses(storeB));
  assert.equal(a.status().conflicts, 1);

  const copied = put(storeA, 'concurrent-song', 'Common ancestor', 'Concurrent edits');
  await a.onSongSaved(copied);
  await transfer(first, second);
  await b.refresh();
  await Promise.all([
    a.onSongSaved(put(storeA, 'concurrent-song', 'Lyrics saved on Mac', 'Concurrent edits')),
    b.onSongSaved(put(storeB, 'concurrent-song', 'Lyrics saved on Windows', 'Concurrent edits'))
  ]);
  await transfer(first, second);
  await transfer(second, first);
  await Promise.all([a.refresh(), b.refresh()]);
  for (const store of [storeA, storeB]) {
    assert.deepEqual(verses(store, 'Concurrent edits'), ['Lyrics saved on Mac', 'Lyrics saved on Windows']);
    assert.equal(store.items('Concurrent edits', 'song').some(item => item.title.includes('Sync conflict')), true);
  }
});

test('propagates an explicit deletion but keeps an unseen concurrent edit and never infers deletions from missing files', async t => {
  const { a, b, first, second, storeA, storeB } = await fixture(t);
  put(storeA, 'intentional-delete', 'Delete this', 'Known deletion');
  put(storeA, 'delete-conflict', 'Common ancestor', 'Deletion conflict');
  await a.attach(first);
  await transfer(first, second);
  await b.attach(second);
  for (const file of await readdir(second)) await rm(join(second, file));
  await b.refresh();
  assert.deepEqual(verses(storeB, 'Known deletion'), ['Delete this']);
  await transfer(first, second);
  await b.refresh();

  storeA.deleteItem('intentional-delete');
  storeA.deleteItem('delete-conflict');
  await new SongFolder(storeA).refresh();
  await b.onSongSaved(put(storeB, 'delete-conflict', 'Concurrent edit survives', 'Deletion conflict'));
  await transfer(first, second);
  await transfer(second, first);
  await Promise.all([a.refresh(), b.refresh()]);
  for (const store of [storeA, storeB]) {
    assert.deepEqual(verses(store, 'Known deletion'), []);
    assert.deepEqual(verses(store, 'Deletion conflict'), ['Concurrent edit survives']);
  }
});

test('publishes beyond the search cap, preserves unrelated content, and detach keeps both libraries', async t => {
  const { a, b, first, second, root, storeA, storeB } = await fixture(t);
  const unrelated = join(first, 'Notes.json');
  await writeFile(unrelated, 'Do not touch');
  await writeFile(join(first, 'damaged.ilumin8-song.json'), 'bad json');
  if (process.platform !== 'win32') await symlink(unrelated, join(first, 'linked.ilumin8-song.json'));
  storeA.transaction(() => {
    for (let index = 0; index < 505; index++) put(storeA, 'song-' + index, 'Lyrics', 'Bulk ' + String(index).padStart(3, '0'));
  });
  await a.attach(first);
  assert.equal(await readFile(unrelated, 'utf8'), 'Do not touch');
  assert.ok(a.status().skipped > 0);
  assert.equal(a.status().pending, 0);
  await transfer(first, second);
  await b.attach(second);
  assert.equal(storeB.items('Bulk 504', 'song').length, 1);
  const count = (await readdir(second)).length;
  await b.detach();
  assert.equal(b.status().folder, null);
  assert.equal(storeB.items('Bulk 504', 'song').length, 1);
  assert.equal((await readdir(second)).length, count);
  await assert.rejects(b.attach(join(root, 'not-a-directory')), /ENOENT/i);
});

test('recovers an interrupted first publication when its local song was deleted in flight', async t => {
  const { a, b, first, second, storeA, storeB } = await fixture(t);
  put(storeA, 'in-flight-song', 'Never resurrect this', 'In-flight song');
  const writeSetting = storeA.writeSetting.bind(storeA);
  let interrupted = false;
  storeA.writeSetting = (key, value) => {
    if (key === 'song-folder' && value?.attempts?.some(([id]) => id === 'in-flight-song')) {
      const saved = writeSetting(key, value);
      storeA.deleteItem('in-flight-song');
      interrupted = true;
      return saved;
    }
    if (key === 'song-folder' && interrupted) throw new Error('Simulated loss of the final sync checkpoint');
    return writeSetting(key, value);
  };
  await a.attach(first);
  assert.equal(interrupted, true);
  assert.match(a.status().error, /final sync checkpoint/);
  storeA.writeSetting = writeSetting;
  await new SongFolder(storeA).refresh();
  await transfer(first, second);
  await b.attach(second);
  assert.deepEqual(verses(storeA, 'In-flight song'), []);
  assert.deepEqual(verses(storeB, 'In-flight song'), []);
});

test('keeps local media details and reports songs that need local-only media', async t => {
  const { a, b, first, second, storeA, storeB } = await fixture(t);
  const mediaId = '01b3bb98-e95a-4abc-8cd4-a330f200cd7d';
  const portable = put(storeA, 'text-with-cover', 'Portable lyrics', 'With cover');
  storeA.saveItem({ ...portable, slides: [{ ...portable.slides[0], backgroundId: mediaId }] });
  storeA.saveItem({ id: 'only-media', title: 'Video only', kind: 'song', slides: [{ label: 'Video', mediaId, mediaType: 'video' }] });
  await a.attach(first);
  assert.equal(a.status().pending, 1);
  assert.match(a.status().error, /media-only/);
  assert.equal(storeA.items('With cover', 'song')[0].slides[0].backgroundId, mediaId);
  assert.equal(storeA.items('Video only', 'song')[0].slides[0].mediaId, mediaId);
  await transfer(first, second);
  await b.attach(second);
  assert.deepEqual(verses(storeB, 'With cover'), ['Portable lyrics']);
  assert.equal(storeB.items('With cover', 'song')[0].slides[0].backgroundId, undefined);
  assert.equal(storeB.items('Video only', 'song').length, 0);
});

test('coalesces a save during publication into an immediate follow-up pass', async t => {
  const { a, first, storeA } = await fixture(t);
  await a.attach(first);
  const writeSetting = storeA.writeSetting.bind(storeA);
  let late;
  storeA.writeSetting = (key, value) => {
    const saved = writeSetting(key, value);
    if (!late && key === 'song-folder' && value?.attempts?.some(([id]) => id === 'first-of-two')) {
      late = a.onSongSaved(put(storeA, 'second-of-two', 'Second text', 'Second of two'));
    }
    return saved;
  };
  await a.onSongSaved(put(storeA, 'first-of-two', 'First text', 'First of two'));
  await late;
  assert.equal(a.status().pending, 0);
  const files = await readdir(first);
  assert(files.some(name => name.startsWith('First-of-two--')));
  assert(files.some(name => name.startsWith('Second-of-two--')));
});
