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

test('long sentences are split at a comma', () => {
  const text = 'So she was considering in her own mind as well as she could, whether the pleasure would be worth the trouble.';
  const long = createTimeline({ parts: [{ text, start: 0, duration: 10 }] });
  const { start, end } = long.phraseAt(long.wordAt(0));
  assert.equal(text.slice(start, end), 'So she was considering in her own mind as well as she could,');
});

test('a character gives back the time at which it is read', () => {
  for (const seconds of [0, 3.3, 9.9, 10, 12.5]) {
    assert.ok(Math.abs(timeline.timeAt(timeline.charAt(seconds)) - seconds) < 1e-9);
  }
  assert.equal(timeline.timeAt(-5), 0);
  assert.equal(timeline.timeAt(999), 15);
});

test('picking a word lands on that word', () => {
  for (const { index, 0: word } of timeline.text.matchAll(/\S+/g)) {
    assert.equal(slice(timeline.wordAt(timeline.timeAt(index + 0.5))), word);
  }
});
