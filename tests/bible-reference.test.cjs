const { test } = require('node:test');
const assert = require('node:assert/strict');
const { scriptureBook, scriptureReference } = require('../src/bible-reference.ts');

const primary = { 1: 'Geneza', 5: 'Deuteronomul', 18: 'Iov', 19: 'Psalmii', 43: 'Ioan', 62: '1 Ioan' };
const second = { 1: 'Genesis', 5: 'Deuteronomy', 18: 'Job', 19: 'Psalms', 43: 'John', 62: '1 John' };

test('accepts chapter-only, colon, and space-separated references in either language', () => {
  for (const input of ['gen 1', 'Geneza 1', 'Genesis 1']) {
    assert.deepEqual(scriptureReference(input, primary), { book: 1, chapter: 1 });
  }
  for (const input of ['Gen 1 1', 'Genesis 1:1', 'GEN  1 : 1', 'Geneza 1 1']) {
    assert.deepEqual(scriptureReference(input, primary, second), { book: 1, chapter: 1, verse: 1 });
  }
  assert.deepEqual(scriptureReference('1 John 2 3', primary), { book: 62, chapter: 2, verse: 3 });
  assert.deepEqual(scriptureReference('1Ioan 2:3', primary), { book: 62, chapter: 2, verse: 3 });
});

test('resolves familiar spoken aliases and ignores Romanian diacritics', () => {
  assert.deepEqual(scriptureReference('gob 2', primary), { book: 18, chapter: 2 });
  assert.deepEqual(scriptureReference('dut 3', primary), { book: 5, chapter: 3 });
  assert.deepEqual(scriptureReference('ieș 3:5', { 2: 'Exodul' }), { book: 2, chapter: 3, verse: 5 });
  assert.deepEqual(scriptureReference('iep 3:5', { 2: 'Exodul' }, { 2: 'Iepureni' }), { book: 2, chapter: 3, verse: 5 });
});

test('accepts inclusive ranges within one chapter', () => {
  for (const input of ['Genesis 1:2-5', 'Geneza 1:2 – 5', 'Gen 1 2-5']) {
    assert.deepEqual(scriptureReference(input, primary, second), { book: 1, chapter: 1, verse: 2, endVerse: 5 });
  }
  assert.deepEqual(scriptureReference('Genesis 1:2-2', primary), { book: 1, chapter: 1, verse: 2 });
});

test('rejects incomplete names, ambiguous abbreviations, invalid ranges and unavailable books', () => {
  for (const input of ['Gener 1', 'Genes 1', 'Deuter 2', 'Ge 1', 'Gen 1:', 'Gen 0', 'Gen 1 0', 'Genesis 1 text', 'Gen 1:5-2', 'Gen 1:1-2:3', 'Gen 1:2-', 'Gen 1:2-9007199254740992']) {
    assert.equal(scriptureReference(input, primary, second), null, input);
  }
  assert.equal(scriptureReference('Jud 1', { 7: 'Judges', 65: 'Jude' }), null);
  assert.equal(scriptureReference('Genesis 1:1', { 2: 'Exodus' }), null);
  assert.deepEqual(scriptureReference('Gen 1', { 1: 'Genesis', 2: 'Genealogy' }), { book: 1, chapter: 1 });
});

test('a short book name can navigate before the operator enters a chapter', () => {
  assert.equal(scriptureBook('gen', primary), 1);
  assert.equal(scriptureBook('Iov', primary), 18);
  assert.equal(scriptureBook('Gene', primary), 1);
  assert.equal(scriptureBook('Genes', primary), undefined);
});
