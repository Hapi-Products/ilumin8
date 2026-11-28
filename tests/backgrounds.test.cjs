const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, mkdir, rm, symlink, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { Presentation, Store, validateItem } = require('../app/core.cjs');
const { wallpaperFolder, wallpaperPaths, wallpaperKey, withDefaultBackground } = require('../app/backgrounds.cjs');

const video = '750bd500-3866-4e18-be13-b417d7f8856a';
const photo = '7874a0b6-9192-4d83-ab24-95ca74c15621';
const overrides = [{ id: 'inherit', label: 'Verse 1', text: 'Lyric' },
  { id: 'black', label: 'Chorus', text: 'Another lyric', backgroundId: null },
  { id: 'photo', label: 'Bridge', text: '', backgroundId: photo }];

test('black is the persisted default and slide wallpaper overrides survive validation', () => {
  const store = new Store(':memory:');
  try {
    assert.equal(store.getSettings().backgroundId, null);
    assert.equal(store.getSettings().backgroundType, null);
    const settings = store.setSettings({ backgroundId: video, backgroundType: 'video' });
    const item = validateItem({ title: 'Song', kind: 'song', slides: overrides });
    const deck = { title: item.title, slides: item.slides, index: 0 };
    const decorated = withDefaultBackground(deck, settings);
    assert.equal(deck.slides[0].backgroundId, undefined);
    assert.equal(decorated.slides[0].backgroundId, video);
    assert.equal(decorated.slides[0].backgroundType, 'video');
    assert.equal(decorated.slides[1].backgroundId, null);
    assert.equal(decorated.slides[2].backgroundId, photo);
    assert.equal(decorated.slides[2].backgroundType, undefined);
    assert.equal(withDefaultBackground(deck, { backgroundId: null }), deck);
  } finally { store.close(); }
});

test('the Wallpapers folder imports only regular supported files and identifies duplicates by content', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'ilumin8-wallpapers-'));
  const folder = join(temp, 'Wallpapers');
  try {
    assert.equal(await wallpaperFolder(folder), folder);
    const first = join(folder, 'Blue sky.mp4');
    const copy = join(folder, 'Night sky.MP4');
    await Promise.all([
      writeFile(first, 'same fixture bytes'),
      writeFile(copy, 'same fixture bytes'),
      writeFile(join(folder, 'Unsupported.txt'), 'skip'),
      mkdir(join(folder, 'Folder.mp4'))
    ]);
    if (process.platform !== 'win32') await symlink(first, join(folder, 'Alias.mp4'));
    assert.deepEqual(await wallpaperPaths(folder, name => /\.mp4$/i.test(name)), [first, copy]);
    assert.equal(await wallpaperKey(first, 100), await wallpaperKey(copy, 100));
    await assert.rejects(wallpaperKey(first, 2), /media file under/);
  } finally { await rm(temp, { recursive: true, force: true }); }
});

test('changing the default immediately refreshes the live deck without losing slide overrides or cue state', () => {
  let settings = { backgroundId: null };
  const presentation = new Presentation(deck => withDefaultBackground(deck, settings));
  const input = { title: 'Song', slides: overrides, index: 0 };
  assert.equal(presentation.refreshLive(), presentation.state);
  const initial = presentation.command('take', input);
  const nextPreview = presentation.command('preview', { ...input, title: 'Next song' }).preview;
  presentation.command('jump', 1);
  const before = presentation.command('black');
  let update;
  presentation.once('change', state => { update = state; });
  settings = { backgroundId: video, backgroundType: 'video' };
  const live = presentation.refreshLive();
  assert.equal(update, live);
  assert.equal(live.revision, before.revision + 1);
  assert.equal(live.mode, 'black');
  assert.equal(live.startedAt, before.startedAt);
  assert.equal(live.part, before.part);
  assert.equal(live.live.index, 1);
  assert.equal(live.preview, nextPreview);
  assert.equal(initial.live.slides[0].backgroundId, undefined);
  assert.equal(live.live.slides[0].backgroundId, video);
  assert.equal(live.live.slides[1].backgroundId, null);
  assert.equal(live.live.slides[2].backgroundId, photo);
  assert.equal(presentation.refreshLive(), live);
  settings = { backgroundId: null };
  assert.equal(presentation.refreshLive().live.slides[0].backgroundId, undefined);
  settings = { backgroundId: video };
  presentation.refreshLive();
  presentation.command('preview', null);
  const returned = presentation.command('return-preview');
  assert.equal(returned.live, null);
  assert.equal(returned.preview.index, 1);
  assert.equal(returned.preview.slides[0].backgroundId, undefined);
});
