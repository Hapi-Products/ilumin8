const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Store } = require('../app/core.cjs');
const { searchSongs, getSong } = require('../app/resurse-crestine.cjs');
const { applySongText, formatSongText } = require('../src/song-text.ts');

const result = { id: '1234', title: 'Synthetic song', title_slug: 'synthetic-song', author: 'Fixture author', kind: 'text', slug: 'cantece' };
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<song><title>Synthetic song &amp; verses</title><author>Original writer</author>
  <copyright>Example notice</copyright><presentation>V1 C V2 C</presentation><lyrics>
[V1]
 First line
 .C G
 Second line

[C]
 &lt;A refrain&gt;
 ||
 A second part of the same refrain

[V2]
 New verse
 </lyrics></song>`;

test('search requests the lyric catalog and returns only validated song matches', async () => {
  const data = await searchSongs('  Cântare & pace  ', async (url, options) => {
    assert.equal(url.origin, 'https://www.resursecrestine.ro');
    assert.equal(url.pathname, '/web-api-search');
    assert.equal(url.searchParams.get('search_in'), '2');
    assert.equal(url.searchParams.get('search_text'), 'Cântare & pace');
    assert.equal(options.redirect, 'error');
    return Response.json({ Results: [result, { ...result, id: '99', title_slug: '../unsafe' }, { ...result, kind: 'audio' }] });
  });
  assert.deepEqual(data, [{ id: '1234', title: 'Synthetic song', slug: 'synthetic-song', author: 'Fixture author' }]);
});

test('the OpenSong download produces editable sections, source credit and the published order', async () => {
  const song = await getSong({ id: '1234', slug: 'synthetic-song' }, async url => {
    assert.equal(url.href, 'https://www.resursecrestine.ro/cantece/opensong/1234');
    return new Response(xml);
  });
  assert.equal(song.title, 'Synthetic song & verses');
  assert.equal(song.source.author, 'Original writer');
  assert.equal(song.source.copyright, 'Example notice');
  assert.equal(song.source.url, 'https://www.resursecrestine.ro/cantece/1234/synthetic-song');
  assert.deepEqual(song.slides.map(({ label, text }) => [label, text]), [
    ['Verse 1', 'First line\nSecond line'],
    ['Chorus', '<A refrain>'],
    ['Chorus (2)', 'A second part of the same refrain'],
    ['Verse 2', 'New verse']
  ]);
  assert.deepEqual(song.order.map(id => song.slides.find(slide => slide.id === id).text), [
    'First line\nSecond line', '<A refrain>', 'A second part of the same refrain', 'New verse', '<A refrain>', 'A second part of the same refrain'
  ]);
  const store = new Store(':memory:');
  try {
    assert.equal(store.getSettings().resurseCrestine, true);
    assert.deepEqual(store.saveItem(song).source, song.source);
  } finally { store.close(); }
});

test('invalid selections, oversized responses and unusable exports are rejected', async () => {
  await assert.rejects(getSong({ id: '1/../../', slug: 'invalid' }, () => assert.fail('sent invalid request')));
  await assert.rejects(searchSongs('lyrics', async () => new Response('x'.repeat(1024 * 1024 + 1))), /too large/);
  await assert.rejects(getSong({ id: '1234', slug: 'synthetic-song' }, async () => new Response('<html/>')), /could not read/i);
  await assert.rejects(getSong({ id: '1234', slug: 'synthetic-song' }, async () => new Response(xml.replace('V1 C V2 C', 'V1 Z C'))), /could not read/i);
});

test('whole-song edits preserve slide attributes and repeated custom order through moves and renames', () => {
  const slides = [
    { id: 'a', label: 'Verse 1', text: 'First lyric\n\nLast line', textColor: '#111111' },
    { id: 'b', label: 'Chorus', text: 'Refrain', caption: 'Original caption' },
    { id: 'c', label: 'Closing', text: '', mediaId: 'figure' }
  ];
  const song = { slides, order: ['a', 'b', 'c', 'b'] };
  assert.deepEqual(applySongText(song, formatSongText(slides)), song);
  const edited = applySongText(song, 'Refren:\nRefrain\n\n[Verse 1]\nNew lyric\n\n[Bridge]\nNew bridge');
  assert.deepEqual(edited.slides.slice(0, 2), [
    { ...slides[1], label: 'Refren' }, { ...slides[0], text: 'New lyric' }
  ]);
  assert.deepEqual(edited.order, ['a', 'b', 'b', edited.slides[2].id]);
  assert.deepEqual(applySongText({ slides: [], order: [] }, 'Stanza one\n\nStanza two').slides.map(x => x.label), ['Verse 1', 'Verse 2']);
});

test('whole-song text can round-trip literal heading-shaped lyric lines and custom labels', () => {
  const slide = { id: 'a', label: 'Verse [closing]', text: 'Verse 3:\n[Bridge]\n\\A lyric\nFirst line' };
  const song = { slides: [slide], order: [] };
  assert.deepEqual(applySongText(song, formatSongText(song.slides)), song);
});
