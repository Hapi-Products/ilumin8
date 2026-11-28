const assert = require('node:assert/strict');
const { test } = require('node:test');
const { cueRuns, followCues, songPresentationSlides } = require('../app/song-order.mjs');

test('uses only real song sections and repeats one explicit chorus after verses', () => {
  const [one, chorus, two, bridge] = ['Strofă 1', 'Refren', 'Strofă 2', 'Bridge'].map((label, id) => ({ id: String(id), label }));
  const item = { kind: 'song', slides: [one, chorus, two, bridge], order: [] };
  assert.deepEqual(songPresentationSlides(item), [one, chorus, two, chorus, bridge]);
  assert.deepEqual(songPresentationSlides({ ...item, order: [bridge.id, two.id, chorus.id] }), [bridge, two, chorus]);
  assert.deepEqual(songPresentationSlides({ ...item, slides: [one] }), [one]);
});

test('groups identical consecutive song slides and preserves changed and separated cues', () => {
  const chorus = { id: 'chorus', label: 'Chorus', text: 'We sing\nAmin', transition: 'fade' };
  const second = { ...chorus, id: 'chorus2', label: 'Again' };
  const changedText = { ...chorus, secondary: 'Another translation' };
  const changedStyle = { ...chorus, backgroundId: 'art' };
  const video = { ...chorus, mediaId: 'video', mediaType: 'video' };
  const slides = [chorus, second, changedText, chorus, changedStyle, chorus, video, video];
  assert.deepEqual(cueRuns({ kind: 'song', slides }), [
    { first: 0, last: 1 }, { first: 2, last: 2 }, { first: 3, last: 3 }, { first: 4, last: 4 },
    { first: 5, last: 5 }, { first: 6, last: 6 }, { first: 7, last: 7 }
  ]);
  assert.deepEqual(cueRuns({ kind: 'scripture', slides: [chorus, second] }), [{ first: 0, last: 0 }, { first: 1, last: 1 }]);
  const fourPasses = followCues({ kind: 'song', index: 2, slides: [chorus, second, chorus, chorus, changedText] });
  assert.deepEqual(fourPasses.currentRepeat, { position: 3, count: 4 });
  assert.equal(fourPasses.next, changedText);
});
