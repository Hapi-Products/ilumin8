const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Store, validateItem } = require('../app/core.cjs');
const { scriptureSlide, layoutSavedScripture } = require('../src/bible-layout.ts');

const english = { id: 'en', title: 'English Test', language: 'en', books: { 1: 'Genesis' }, copyright: 'English rights', count: 1 };
const romanian = { id: 'ro', title: 'Romanian Test', language: 'ro', books: { 1: 'Geneza' }, copyright: 'Romanian rights', count: 1 };
const missing = 'Verse missing in this translation.';

function pairedVerse(primary, secondary, secondaryText = secondary.id + ' text') {
  return { book: 1, chapter: 1, verse: 1, bookName: primary.books[1], secondaryBookName: secondary.books[1],
    text: primary.id + ' text', secondaryText, translationTitle: primary.title, copyright: primary.copyright,
    secondaryTitle: secondary.title, secondaryCopyright: secondary.copyright };
}

test('one heading preserves book names in the chosen order and both translations stack in reading order', () => {
  for (const [primary, secondary, heading] of [[english, romanian, 'Genesis (Geneza) 1:1'], [romanian, english, 'Geneza (Genesis) 1:1']]) {
    const slide = scriptureSlide(pairedVerse(primary, secondary), primary, secondary, missing);
    const item = validateItem({ title: heading, kind: 'scripture', slides: [slide] });
    assert.equal(item.slides[0].heading, heading);
    assert.deepEqual([slide.text, slide.secondary], [primary.id + ' text', secondary.id + ' text']);
    assert.equal(slide.caption, primary.copyright);
    assert.equal(slide.secondaryCaption, secondary.copyright);
  }
});

test('missing verses preserve the reference and omit attribution for the absent translation', () => {
  const slide = scriptureSlide(pairedVerse(romanian, english, null), { ...romanian, projectCopyright: false }, english, missing);
  assert.equal(slide.heading, 'Geneza (Genesis) 1:1');
  assert.equal(slide.secondary, missing);
  assert.equal(slide.caption, undefined);
  assert.equal(slide.secondaryCaption, undefined);
});

test('saved scripture shifts repeated references to one heading while preserving required credit', () => {
  const slide = { id: 'legacy', label: 'Geneza 1:1', text: 'ro text', secondary: 'en text',
    caption: 'Geneza 1:1 · Romanian Test · Romanian rights',
    secondaryCaption: 'Genesis 1:1 · English Test · English rights' };
  const layout = layoutSavedScripture(slide, [{ ...romanian, projectCopyright: false }, english]);
  assert.equal(layout.heading, 'Geneza (Genesis) 1:1');
  assert.equal(layout.caption, undefined);
  assert.equal(layout.secondaryCaption, 'English rights');
  assert.deepEqual(layoutSavedScripture(layout, []), layout);
});

test('changing presentation attribution keeps the imported publisher notice in the library', () => {
  const store = new Store(':memory:');
  try {
    const imported = store.saveBible({ ...english, verses: [{ book: 1, chapter: 1, verse: 1, text: 'Test' }] });
    assert.notEqual(imported.projectCopyright, false);
    assert.equal(store.setBibleProjectCopyright(imported.id, false).projectCopyright, false);
    assert.equal(store.setBibleTextColor(imported.id, '#95dfff').textColor, '#95dfff');
    assert.throws(() => store.setBibleTextColor(imported.id, 'invalid'));
    const style = store.setBibleStyle(imported.id, { font: 'Georgia', bold: false, italic: true });
    assert.deepEqual([style.font, style.bold, style.italic], ['Georgia', false, true]);
    assert.deepEqual([store.translations()[0].font, store.translations()[0].bold, store.translations()[0].italic], ['Georgia', false, true]);
    assert.equal(store.translations()[0].copyright, 'English rights');
    assert.equal(store.verses({ translation: imported.id })[0].copyright, 'English rights');
    assert.equal(store.setBibleProjectCopyright(imported.id, true).projectCopyright, true);
    assert.throws(() => store.setBibleStyle(imported.id, { italic: false, color: 'invalid', projectCopyright: false }));
    assert.equal(store.translations()[0].projectCopyright, true);
    const saved = store.setBibleStyle(imported.id, { color: '#223344', projectCopyright: false });
    assert.deepEqual([saved.textColor, saved.projectCopyright, saved.font], ['#223344', false, 'Georgia']);
  } finally { store.close(); }
});

test('translation colors follow language order and remain in an already prepared slide', () => {
  const top = { ...romanian, textColor: '#85dcff' };
  const bottom = { ...english, textColor: '#ffe182' };
  const slide = { id: 'saved', ...scriptureSlide(pairedVerse(top, bottom), top, bottom, missing) };
  assert.deepEqual([slide.textColor, slide.secondaryTextColor], ['#85dcff', '#ffe182']);
  const refreshed = layoutSavedScripture(slide, [{ ...top, textColor: '#ffffff' }, bottom]);
  assert.equal(refreshed.textColor, '#ffffff');
  assert.equal(slide.textColor, '#85dcff');
});

test('public-domain notices stay out of the slide and required publisher credits remain', () => {
  const top = { ...romanian, copyright: 'Domeniu public' };
  const bottom = { ...english, copyright: 'This translation is in the public domain.' };
  const slide = scriptureSlide(pairedVerse(top, bottom), top, bottom, missing);
  assert.equal(slide.caption, undefined);
  assert.equal(slide.secondaryCaption, undefined);
  const license = 'This edition is not public domain. Required publisher attribution.';
  assert.equal(scriptureSlide(pairedVerse(top, { ...bottom, copyright: license }), top, bottom, missing).secondaryCaption, license);
});

test('each translation can update font, weight, and italics independently on a saved slide', () => {
  const top = { ...romanian, font: 'Georgia', bold: true, italic: false };
  const bottom = { ...english, font: 'Arial', bold: false, italic: true };
  const slide = { id: 'styled', ...scriptureSlide(pairedVerse(top, bottom), top, bottom, missing) };
  assert.deepEqual([slide.textFont, slide.textBold, slide.textItalic], ['Georgia', true, false]);
  assert.deepEqual([slide.secondaryTextFont, slide.secondaryTextBold, slide.secondaryTextItalic], ['Arial', false, true]);
  const refreshed = layoutSavedScripture(slide, [{ ...top, font: 'Palatino', bold: false }, { ...bottom, italic: false }]);
  assert.deepEqual([refreshed.textFont, refreshed.textBold, refreshed.textItalic], ['Palatino', false, false]);
  assert.deepEqual([refreshed.secondaryTextFont, refreshed.secondaryTextBold, refreshed.secondaryTextItalic], ['Arial', false, false]);
});
