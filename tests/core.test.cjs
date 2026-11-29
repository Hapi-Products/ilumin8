const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { Store, Presentation, importVerseView, importXml } = require('../app/core.cjs');

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ilumin8-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function legacyWorkspace(t) {
  const file = join(workspace(t), 'app.sqlite');
  const store = new Store(file);
  store.saveProfile({ id: 'english', name: 'English Service', language: 'en', theme: 'Dusk' });
  store.saveProfile({ id: 'romanian', name: 'Romanian Service', language: 'ro', theme: 'Meadow' });
  store.saveProfile({ id: 'youth', name: 'Youth Service', language: 'en', theme: 'Midnight' });
  const sample = store.getSchedule('sunday');
  const entries = sample.entries.map(({ item }) => {
    store.deleteItem(item.id);
    const slides = item.slides.map(slide => ({ ...slide, id: undefined }));
    return { item: store.saveItem({ ...item, id: undefined, slides }) };
  });
  store.saveSchedule({ ...sample, name: 'Sunday Worship', entries });
  store.deleteSchedule('sunday-evening');
  store.db.prepare('DELETE FROM settings WHERE key = ?').run('sundayServiceDefaults');
  return { file, store };
}

test('new workspaces have customizable Sunday Morning and Sunday Evening defaults', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  assert.deepEqual(store.profiles().map(({ id, name, language }) => ({ id, name, language })), [
    { id: 'english', name: 'Sunday Morning', language: 'en' },
    { id: 'romanian', name: 'Sunday Evening', language: 'en' }
  ]);
  assert.equal(store.getSettings().profileId, 'english');
  assert.equal(store.getSettings().scheduleId, 'sunday');
  const morning = store.getSchedule('sunday');
  assert.equal(morning.name, 'Sunday Morning');
  assert.equal(morning.entries.length, 6);
  const evening = store.getSchedule('sunday-evening');
  assert.deepEqual(evening, { id: 'sunday-evening', name: 'Sunday Evening', profileId: 'romanian', entries: [] });
  store.saveSchedule({ ...evening, name: 'Choir Service' });
  assert.equal(store.getSchedule(evening.id).name, 'Choir Service');
  const custom = store.saveProfile({ name: 'Choir', language: 'ro' });
  const customSchedule = store.saveSchedule({ name: 'Friday choir', profileId: custom.id, entries: [] });
  assert.deepEqual(store.schedules(custom.id), [customSchedule]);
});

test('service dates can be set and cleared without changing the schedule entries', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const original = store.getSchedule('sunday');
  const startsAt = '2026-11-12T20:20:00.000Z';
  assert.deepEqual(store.setScheduleStart(original.id, startsAt), { ...original, startsAt });
  assert.equal(store.schedules(original.profileId)[0].startsAt, startsAt);
  assert.throws(() => store.setScheduleStart(original.id, '2026-11-31T20:20:00.000Z'));
  assert.equal(store.getSchedule(original.id).startsAt, startsAt);
  assert.deepEqual(store.setScheduleStart(original.id, null), original);
});

test('fresh workspaces identify the same sample songs and sections', t => {
  const first = new Store(':memory:');
  const second = new Store(':memory:');
  t.after(() => { first.close(); second.close(); });
  const songs = first.items('', 'song');
  assert.equal(songs.length, 3);
  assert.deepEqual(songs, second.items('', 'song'));
});

test('upgrade renames untouched defaults while retaining original schedule and item IDs', t => {
  const { file, store } = legacyWorkspace(t);
  const sample = store.getSchedule('sunday');
  const originalLibrary = store.items();
  store.close();

  const upgraded = new Store(file);
  assert.deepEqual(upgraded.profiles().map(value => value.name), ['Sunday Morning', 'Sunday Evening']);
  assert.deepEqual(upgraded.getSchedule('sunday'), { ...sample, name: 'Sunday Morning' });
  assert.deepEqual(upgraded.items(), originalLibrary);
  assert.equal(upgraded.getSchedule('sunday-evening').name, 'Sunday Evening');
  upgraded.deleteSchedule('sunday-evening');
  upgraded.close();

  const reopened = new Store(file);
  t.after(() => reopened.close());
  assert.equal(reopened.getSchedule('sunday-evening'), undefined);
  assert.deepEqual(reopened.getSchedule('sunday'), { ...sample, name: 'Sunday Morning' });
});

test('upgrade preserves edited defaults, active preferences, and in-use youth profile', t => {
  const { file, store } = legacyWorkspace(t);
  const morning = store.saveProfile({ ...store.profiles().find(value => value.id === 'english'), font: 'Georgia' });
  const sample = store.getSchedule('sunday');
  sample.entries[0].item.slides[0].text = 'A personalized welcome';
  const editedSchedule = store.saveSchedule(sample);
  const romanianSchedule = store.saveSchedule({ name: 'Rugăciune', profileId: 'romanian', entries: [] });
  const youthSchedule = store.saveSchedule({ name: 'Choir', profileId: 'youth', entries: [] });
  const preferences = store.setSettings({ profileId: 'romanian', scheduleId: romanianSchedule.id, uiLanguage: 'ro', appearance: 'dark' });
  store.close();

  const upgraded = new Store(file);
  t.after(() => upgraded.close());
  assert.deepEqual(upgraded.profiles().find(value => value.id === 'english'), morning);
  assert.deepEqual(upgraded.getSchedule('sunday'), editedSchedule);
  const evening = upgraded.profiles().find(value => value.id === 'romanian');
  assert.equal(evening.name, 'Sunday Evening');
  assert.equal(evening.language, 'ro');
  assert.deepEqual(upgraded.schedules('romanian'), [romanianSchedule]);
  assert.equal(upgraded.profiles().find(value => value.id === 'youth').name, 'Youth Service');
  assert.deepEqual(upgraded.schedules('youth'), [youthSchedule]);
  assert.deepEqual(upgraded.getSettings(), preferences);
});

test('live holds a snapshot while preview and saved lyrics change', () => {
  const p = new Presentation();
  const slides = [{ id: '1', label: 'Verse 1', text: 'Original' }, { id: '2', label: 'Chorus', text: 'Chorus' }];
  p.command('preview', { title: 'Song', slides, index: 0 });
  p.command('take');
  slides[0].text = 'Edited';
  p.command('preview', { title: 'Another song', slides, index: 1 });
  assert.equal(p.state.live.slides[0].text, 'Original');
  p.command('black');
  p.command('next');
  assert.equal(p.state.mode, 'black');
  p.command('resume');
  assert.equal(p.state.live.index, 1);
  assert.equal(p.state.mode, 'slide');
});

test('repeating a live take leaves playback alone and Clear unloads the live deck', () => {
  const presentation = new Presentation();
  presentation.command('preview', {
    title: 'Song', index: 0, slides: [{ id: 'song-verse', label: 'Verse 1', text: 'First verse' }]
  });
  const live = presentation.command('take');
  assert.equal(presentation.command('take'), live);
  const cleared = presentation.command('clear');
  assert.equal(cleared.live, null);
  assert.equal(cleared.startedAt, null);
  assert.equal(cleared.preview, live.preview);
  assert.equal(presentation.command('clear'), cleared);
  assert.equal(presentation.command('resume'), cleared);
  assert.equal(presentation.command('take').live.title, 'Song');
});

test('keyboard shortcuts and the presentation remote start disabled', () => {
  const store = new Store(':memory:');
  try {
    assert.equal(store.getSettings().shortcuts, false);
    assert.equal(store.getSettings().presentationRemote, false);
    store.setSettings({ shortcuts: true, presentationRemote: true });
    assert.equal(store.getSettings().shortcuts, true);
    assert.equal(store.getSettings().presentationRemote, true);
  } finally { store.close(); }
});

test('an explicitly cleared shortcut survives reopening until defaults are restored', t => {
  const file = join(workspace(t), 'shortcut-settings.sqlite');
  const store = new Store(file);
  try {
    store.setSettings({ keyBindings: { liveNext: 'Shift+KeyJ', livePrevious: 'KeyH' } });
    store.setSettings({ keyBindings: { ...store.getSettings().keyBindings, liveNext: null } });
  } finally { store.close(); }
  const reopened = new Store(file);
  try {
    assert.deepEqual(reopened.getSettings().keyBindings, { liveNext: null, livePrevious: 'KeyH' });
    assert.deepEqual(reopened.setSettings({ keyBindings: {} }).keyBindings, {});
  } finally { reopened.close(); }
});

test('the scripture picker defaults to dropdowns and saves the column preference', t => {
  const file = join(workspace(t), 'scripture-picker.sqlite');
  const store = new Store(file);
  try {
    assert.equal(store.getSettings().scripturePicker, 'dropdowns');
    store.setSettings({ scripturePicker: 'columns' });
  } finally { store.close(); }
  const reopened = new Store(file);
  try {
    assert.equal(reopened.getSettings().scripturePicker, 'columns');
    assert.throws(() => reopened.setSettings({ scripturePicker: 'unknown' }));
  } finally { reopened.close(); }
});

test('local library supports Romanian diacritics and persistent service profiles', (t) => {
  const file = join(workspace(t), 'app.sqlite');
  let store = new Store(file);
  const item = store.saveItem({ title: 'Cântare', language: 'ro', kind: 'song', slides: [{ label: 'Verse 1', text: 'Bucurie' }], order: [] });
  const profile = store.saveProfile({ name: 'Youth', language: 'ro' });
  const service = store.saveSchedule({ name: 'Seara', profileId: profile.id, entries: [{ item }] });
  store.close();
  store = new Store(file);
  t.after(() => store.close());
  assert.equal(store.items('cantare', 'song')[0].id, item.id);
  assert.equal(store.schedules(profile.id)[0].id, service.id);
});

test('a scripture schedule can contain the longest Bible chapter', () => {
  const store = new Store(':memory:');
  try {
    const slides = Array.from({ length: 176 }, (_, index) => ({ label: 'Psalm 119:' + (index + 1), text: 'Verse text' }));
    const schedule = store.saveSchedule({
      name: 'Scripture reading', profileId: store.profiles()[0].id,
      entries: [{ item: { kind: 'scripture', title: 'Psalm 119:1-176', slides } }]
    });
    assert.equal(store.getSchedule(schedule.id).entries[0].item.slides.length, 176);
    assert.throws(() => store.saveItem({ kind: 'song', title: 'Oversized song', slides }), /150/);
  } finally { store.close(); }
});

test('imports VerseVIEW SQLite and explicit-number XML into searchable bilingual verses', (t) => {
  const dir = workspace(t);
  const path = join(dir, 'translation.db');
  const fixture = new DatabaseSync(path);
  fixture.exec(`
    CREATE TABLE configuration (title, description, copyrights, booknames);
    INSERT INTO configuration VALUES ('RO', 'Test', 'Test license', 'Geneza, Exodul');
    CREATE TABLE words (wordId INTEGER PRIMARY KEY, word, bookNum, chNum, verseNum);
    INSERT INTO words VALUES (1, 'Cuvânt de test.', 1, 1, 1);
  `);
  fixture.close();
  const store = new Store(join(dir, 'local.sqlite'));
  t.after(() => store.close());
  const ro = store.saveBible(importVerseView(path, 'ro'));
  const en = store.saveBible(importXml('<XMLBIBLE biblename="EN"><BIBLEBOOK bnumber="1" bname="Genesis"><CHAPTER cnumber="1"><VERS vnumber="1">Test verse.</VERS></CHAPTER></BIBLEBOOK></XMLBIBLE>', 'en'));
  assert.equal(store.verses({ translation: ro.id, query: 'cuvant' })[0].text, 'Cuvânt de test.');
  assert.equal(store.verses({ translation: en.id, book: 1, chapter: 1, verse: 1, secondary: ro.id })[0].secondaryText, 'Cuvânt de test.');
  assert.throws(() => importXml('<!DOCTYPE bible><bible/>', 'en'), /DOCTYPE/i);
});

test('library type and language filters apply before search limits', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const slides = [{ label: 'Verse', text: 'Texto' }];
  store.transaction(() => {
    for (let i = 0; i < 505; i++) store.saveItem({ title: 'A song ' + i, language: 'en', kind: 'song', slides });
  });
  const song = store.saveItem({ title: 'Z Cântare', language: 'ro', kind: 'song', slides });
  const media = store.saveItem({ title: 'Z Notice', kind: 'announcement', slides });
  assert.equal(store.items('', 'song', 'RO')[0]?.id, song.id);
  assert.equal(store.items('', 'media').some(item => item.id === media.id), true);
});

test('song search puts the first lyric line ahead of titles and later lyrics', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const save = (title, slides, order = []) => store.saveItem({ title, slides, order, kind: 'song', language: 'ro' }).id;
  const later = save('A Song', [{ label: 'Verse', text: 'Cântăm și noi.\nA later line mentions prieten drag.' }]);
  const reordered = save('B Song', [
    { id: 'verse', label: 'Verse', text: 'Prieten drag' },
    { id: 'chorus', label: 'Chorus', text: 'Sing with me' }
  ], ['chorus', 'verse']);
  const opening = save('Z Song', [
    { id: 'chorus', label: 'Chorus', text: 'Sing with me' },
    { id: 'verse', label: 'Verse', text: 'Príéten,\ndrag, să cântăm!' }
  ], ['verse', 'chorus']);
  const middleOfFirstLine = save('Y Song', [{ label: 'Verse', text: '\nTu ești un prieten drag.\nCântăm' }]);
  save('Unrelated Song', [{ label: 'Verse', text: 'Prieten, astăzi cântăm cu drag.' }]);
  const prefix = save('Prieten drag și bun', [{ label: 'Verse', text: 'Cântăm' }]);
  const exact = save('Priéten drag', [{ label: 'Verse', text: 'Iertare' }]);
  assert.deepEqual(store.items('  PRIETEN drag ', 'song', 'RO').map(song => song.id),
    [opening, middleOfFirstLine, exact, prefix, later, reordered]);
  const typed = store.items('prieten dra', 'song').map(song => song.id);
  assert.deepEqual(typed.slice(0, 2), [opening, middleOfFirstLine]);
  assert.deepEqual(new Set(typed.slice(2, 4)), new Set([exact, prefix]));
  assert.deepEqual(store.items('prieten drag', 'song', 'en'), []);
});

test('song search uses the opening line from the order used during presentation', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const matchesTitle = store.saveItem({ title: 'Pace', kind: 'song', slides: [{ label: 'Verse', text: 'O cântare.' }] });
  const matchesFirst = store.saveItem({ title: 'A doua cântare', kind: 'song', slides: [
    { label: 'Refren', text: 'Lumină' },
    { label: 'Strofa 1', text: 'Har și pace\nCântăm astăzi.' },
    { label: 'Strofa 2', text: 'Cântăm împreună.' }
  ] });
  const matchesLater = store.saveItem({ title: 'A treia cântare', kind: 'song', slides: [
    { label: 'Verse 1', text: 'Lumină\nPace și har.' }
  ] });
  assert.deepEqual(store.items('pace', 'song').map(song => song.id), [matchesFirst.id, matchesTitle.id, matchesLater.id]);
});

test('song search ranks an opening lyric before the result limit', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  store.transaction(() => {
    for (let index = 0; index < 505; index++) {
      store.saveItem({ title: 'A Song ' + index, kind: 'song', slides: [{ label: 'Verse', text: 'Sing about our Lumina.' }] });
    }
  });
  const best = store.saveItem({ title: 'Z Song', kind: 'song', slides: [{ label: 'Verse', text: 'Lumină, har și pace' }] });
  const matches = store.items('lumina', 'song');
  assert.equal(matches.length, 500);
  assert.equal(matches[0].id, best.id);
});

test('operator take consumes Preview, while return queues the same live cue and clears output', () => {
  const p = new Presentation();
  const deck = { title: 'Service cue', kind: 'song', index: 0, slides: [{ label: 'Chorus', text: 'Chorus lyrics' }] };
  p.command('preview', deck);
  assert.equal(p.command('take-preview').preview, null);
  assert.equal(p.state.live.title, 'Service cue');
  assert.equal(p.command('return-preview').mode, 'clear');
  assert.equal(p.state.live, null);
  assert.equal(p.state.preview.title, 'Service cue');
});

test('partial navigation advances song parts and whole navigation advances full slides', () => {
  const p = new Presentation(value => value, () => true);
  const slides = [{ id: 'v1', label: 'Verse 1', text: 'One\nTwo\nThree\nFour' }, { id: 'v2', label: 'Chorus', text: 'Five\nSix\nSeven\nEight' }];
  const started = p.command('take', { title: 'Song', kind: 'song', slides, index: 0 });
  p.command('next-part');
  assert.equal(p.state.live, started.live);
  assert.equal(p.state.startedAt, started.startedAt);
  assert.equal(p.state.live.index, 0);
  assert.equal(p.state.part, 1);
  p.command('next-part');
  assert.equal(p.state.live.index, 1);
  assert.equal(p.state.part, 0);
  p.command('previous-part');
  assert.equal(p.state.live.index, 0);
  assert.equal(p.state.part, 1);
  p.command('next');
  assert.equal(p.state.live.index, 1);
  assert.equal(p.state.part, 0);
  p.command('take', { title: 'Scripture', kind: 'scripture', slides, index: 0 });
  p.command('next-part');
  assert.equal(p.state.live.index, 1);
  assert.equal(p.state.part, 0);
});

test('workspace text effects default off and are saved independently for songs and scripture', () => {
  const store = new Store(':memory:');
  try {
    assert.deepEqual(store.getSettings().songTextEffects, { shadow: false, outline: false });
    assert.deepEqual(store.getSettings().scriptureTextEffects, { shadow: false, outline: false });
    store.setSettings({ songTextEffects: { shadow: true, outline: false } });
    store.setSettings({ scriptureTextEffects: { shadow: false, outline: true } });
    assert.deepEqual(store.getSettings().songTextEffects, { shadow: true, outline: false });
    assert.deepEqual(store.getSettings().scriptureTextEffects, { shadow: false, outline: true });
    assert.throws(() => store.setSettings({ songTextEffects: { shadow: 'true', outline: false } }));
    assert.deepEqual(store.getSettings().songTextEffects, { shadow: true, outline: false });
  } finally { store.close(); }
});

test('sidebar panels start visible and remember their visibility separately', t => {
  const path = join(workspace(t), 'workspace.sqlite');
  const initial = new Store(path);
  try {
    assert.equal(initial.getSettings().showSchedule, true);
    assert.equal(initial.getSettings().showLibrary, true);
    initial.setSettings({ showSchedule: false });
    assert.equal(initial.getSettings().showLibrary, true);
  } finally { initial.close(); }
  const reopened = new Store(path);
  try {
    assert.equal(reopened.getSettings().showSchedule, false);
    reopened.setSettings({ showLibrary: false });
    assert.equal(reopened.getSettings().showSchedule, false);
    assert.equal(reopened.getSettings().showLibrary, false);
  } finally { reopened.close(); }
});

test('a payment slide covers the live song and resumes on the same cue', t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const paymentImageId = '85f369b4-d55e-4577-b560-3b47b6aebf35';
  const logoBackgroundId = 'c15b2efc-19a3-41cb-93cf-1cf666bd29ae';
  assert.equal(store.getSettings().paymentImageId, null);
  store.setSettings({ paymentImageId, logoBackgroundId, logoStyle: 'background', logoShadow: true });
  const settings = store.getSettings();
  assert.deepEqual([settings.paymentImageId, settings.logoBackgroundId, settings.logoStyle, settings.logoShadow],
    [paymentImageId, logoBackgroundId, 'background', true]);

  const presentation = new Presentation();
  presentation.command('take', { title: 'Song', kind: 'song', index: 0, slides: [{ label: 'Verse', text: 'Words' }] });
  const { live, startedAt } = presentation.state;
  assert.equal(presentation.command('payment').mode, 'payment');
  assert.equal(presentation.command('resume').mode, 'slide');
  assert.equal(presentation.state.live, live);
  assert.equal(presentation.state.startedAt, startedAt);
});

test('taking a song and advancing past the final cue emit separate output events', () => {
  const presentation = new Presentation();
  const events = [];
  presentation.on('take', () => events.push('take'));
  presentation.on('song-end', () => events.push('song-end'));
  presentation.command('take', { title: 'Song', kind: 'song', index: 0, slides: [{ label: '1', text: 'First' }, { label: '2', text: 'Last' }] });
  presentation.command('next');
  assert.deepEqual(events, ['take']);
  assert.equal(presentation.state.live.index, 1);
  presentation.command('next');
  assert.deepEqual(events, ['take', 'song-end']);
  assert.equal(presentation.state.live.index, 1);
  presentation.command('black');
  presentation.command('next');
  assert.deepEqual(events, ['take', 'song-end']);
});
