import assert from 'node:assert/strict';
import test from 'node:test';
import { createTimeline } from '../static/scripts/timeline.js';

const timeline = createTimeline({
  parts: [
    { text: 'One two. Three', start: 0, duration: 10 },
    { text: 'four five', start: 10, duration: 5 },
  ],
});
const slice = ({ start, end }) => timeline.text.slice(start, end);

test('joins parts with a space', () => {
  assert.equal(timeline.text, 'One two. Three four five');
});

test('estimates the word inside the current part', () => {
  assert.equal(slice(timeline.wordAt(0)), 'One');
  assert.equal(slice(timeline.wordAt(4)), 'two.');
  assert.equal(slice(timeline.wordAt(9.9)), 'Three');
  assert.equal(slice(timeline.wordAt(10)), 'four');
});

test('clamps times outside the track', () => {
  assert.equal(slice(timeline.wordAt(-1)), 'One');
  assert.equal(slice(timeline.wordAt(99)), 'five');
});

test('phrases end with the sentence and can cross parts', () => {
  assert.equal(slice(timeline.phraseAt(timeline.wordAt(0))), 'One two.');
  assert.equal(slice(timeline.phraseAt(timeline.wordAt(10))), 'Three four five');
});

test('text without punctuation is split into bounded phrases', () => {
  const long = createTimeline({ parts: [{ text: 'word '.repeat(200).trim(), start: 0, duration: 60 }] });
  const { start, end } = long.phraseAt(long.wordAt(30));
  assert.ok(end - start < 160);
});
