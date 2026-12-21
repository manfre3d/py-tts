import assert from 'node:assert/strict';
import test from 'node:test';
import { discLabel, formatTime, formatWords, mp3Name } from '../static/scripts/player.js';

test('formats seconds as minutes and hours', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(43.9), '0:43');
  assert.equal(formatTime(136.056), '2:16');
  assert.equal(formatTime(3725), '1:02:05');
});

test('formats word counts', () => {
  assert.equal(formatWords(1), '1 word');
  assert.equal(formatWords(12345), '12,345 words');
});

test('the label shows the duration only when it is known', () => {
  const file = { filename: 'a.pdf', accent: 'British English', words: 352 };
  assert.deepEqual(discLabel({ ...file, duration: 136 }), {
    name: 'a.pdf',
    detail: 'British English, 352 words',
    side: 'Side A, 2:16',
  });
  assert.equal(discLabel(file).side, 'Side A');
});

test('the download keeps the document name', () => {
  assert.equal(mp3Name('report.v2.pdf'), 'report.v2.mp3');
});
