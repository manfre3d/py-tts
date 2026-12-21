import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CENTER, INNER_RADIUS, OUTER_RADIUS, PITCH, PIVOT, ARM_LENGTH,
  armAngle, needleAngle, spiralPath, spiralPoint, spiralPosition, textWindow, truncate, windowChars, wrapDegrees,
} from '../static/scripts/spiral.js';

const WINDOW_CHARS = 1400;
const radius = ({ x, y }) => Math.hypot(x - CENTER, y - CENTER);
const near = (actual, expected, tolerance = 0.01) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not ${expected}`);
const longText = Array.from({ length: 16000 }, (_, i) => `w${i}`).join(' ').slice(0, 100_000);
const wordStarts = (text) => Array.from(text.matchAll(/\S+/g), (m) => m.index);

test('the spiral starts at the top, on the outer radius', () => {
  const start = spiralPoint(0);
  near(start.x, CENTER);
  near(start.y, CENTER - OUTER_RADIUS);
});

test('the spiral runs clockwise and loses one pitch per turn', () => {
  assert.ok(spiralPoint(0.25).x > CENTER);
  near(radius(spiralPoint(1)), OUTER_RADIUS - PITCH);
  near(radius(spiralPoint(2.5)), OUTER_RADIUS - 2.5 * PITCH);
});

test('the path goes from the outer to the inner radius', () => {
  const points = Array.from(spiralPath().matchAll(/([\d.]+) ([\d.]+)/g), (m) => ({ x: +m[1], y: +m[2] }));
  near(radius(points[0]), OUTER_RADIUS);
  near(radius(points.at(-1)), INNER_RADIUS, 0.05);
});

test('the path has room for a full window, whatever the width of the characters', () => {
  const points = Array.from(spiralPath().matchAll(/([\d.]+) ([\d.]+)/g), (m) => [+m[1], +m[2]]);
  const length = points.slice(1).reduce((sum, [x, y], i) => sum + Math.hypot(x - points[i][0], y - points[i][1]), 0);
  for (const width of [6.5, 7.5, 14.5]) assert.ok(windowChars(width) * width < length * 0.95);
  assert.equal(windowChars(1), 3000);
});

test('short texts are shown whole', () => {
  assert.deepEqual(textWindow('Hello', 0, WINDOW_CHARS), { start: 0, end: 5 });
  assert.deepEqual(textWindow('', 0, WINDOW_CHARS), { start: 0, end: 0 });
});

test('a long text gives a window that holds every word, with context around it', () => {
  for (const position of wordStarts(longText)) {
    const { start, end } = textWindow(longText, position, WINDOW_CHARS);
    assert.ok(end - start <= WINDOW_CHARS);
    assert.ok(start === 0 || position - start >= 200, `no context before ${position}`);
    assert.ok(end === longText.length || end - position >= 200, `no context after ${position}`);
  }
});

test('the window never cuts a word', () => {
  for (const position of wordStarts(longText)) {
    const { start, end } = textWindow(longText, position, WINDOW_CHARS);
    assert.ok(start === 0 || longText[start - 1] === ' ');
    assert.ok(end === longText.length || longText[end] === ' ');
  }
});

test('the window stays still for many words and only moves forward', () => {
  const starts = wordStarts(longText).map((position) => textWindow(longText, position, WINDOW_CHARS).start);
  const moves = starts.filter((start, i) => i && start !== starts[i - 1]);
  assert.ok(starts.every((start, i) => !i || start >= starts[i - 1]));
  assert.ok(moves.length <= longText.length / 600, `${moves.length} moves`);
});

test('at the end of the text the window is full', () => {
  const { start, end } = textWindow(longText, longText.length, WINDOW_CHARS);
  assert.equal(end, longText.length);
  assert.ok(end - start > WINDOW_CHARS - 20);
});

test('text without spaces is cut anywhere, around the position', () => {
  const { start, end } = textWindow('a'.repeat(100_000), 50_000, WINDOW_CHARS);
  assert.ok(start < 50_000 && end > 50_000);
  assert.equal(end - start, WINDOW_CHARS);
});

test('angles are brought between -180 and 180', () => {
  assert.equal(wrapDegrees(350), -10);
  assert.equal(wrapDegrees(-725), -5);
  assert.equal(wrapDegrees(90), 90);
});

test('the angle along the spiral keeps growing turn after turn', () => {
  for (const turns of [0, 0.2, 0.5, 0.99, 1, 3.4, 11]) {
    const position = spiralPosition(spiralPoint(turns));
    near(position.angle, (turns - 0.25) * 360, 1e-6);
    near(position.radius, OUTER_RADIUS - turns * PITCH, 1e-6);
  }
});

test('the arm reaches every groove without changing length', () => {
  for (let r = INNER_RADIUS; r <= OUTER_RADIUS + 70; r += 10) {
    const direction = (armAngle(r) * Math.PI) / 180;
    const head = { x: PIVOT.x + ARM_LENGTH * Math.cos(direction), y: PIVOT.y + ARM_LENGTH * Math.sin(direction) };
    near(radius(head), r, 1e-6);
    near((Math.atan2(head.y - CENTER, head.x - CENTER) * 180) / Math.PI, needleAngle(r), 1e-6);
  }
});

test('the arm moves steadily inwards', () => {
  const angles = Array.from({ length: 30 }, (_, i) => armAngle(OUTER_RADIUS - i * 8));
  assert.ok(angles.every((angle, i) => !i || angle < angles[i - 1]));
});

test('truncate keeps what fits and marks the cut', () => {
  const fits = (value) => value.length <= 8;
  assert.equal(truncate('a.pdf', fits), 'a.pdf');
  assert.equal(truncate('12345678', fits), '12345678');
  assert.equal(truncate('a-long-name.pdf', fits), 'a-long-…');
  assert.equal(truncate('alice chapter', fits), 'alice c…');
  assert.equal(truncate('alice - chapter', (value) => value.length <= 7), 'alice…');
});
