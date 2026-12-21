import assert from 'node:assert/strict';
import test from 'node:test';
import { advance, describe, startCutting } from '../static/scripts/cutting.js';

const job = { filename: 'a.pdf', words: 6, parts: ['one two', 'three four', 'five six'] };
const run = (cleanup, ...events) => describe(events.reduce(advance, startCutting({ ...job, cleanup })));
const steps = (view) => Object.fromEntries(view.steps.map(({ name, state }) => [name, state]));
const parts = { parts: job.parts };

test('starts by reading the file', () => {
  const view = run(false);
  assert.equal(view.status, 'Reading your file');
  assert.deepEqual(steps(view), { read: 'cur', record: 'todo', ready: 'todo' });
  assert.equal(view.cutting, null);
});

test('the clean step exists only when AI cleanup was requested', () => {
  assert.deepEqual(steps(run(true, { status: 'cleaning' })), {
    read: 'ok', clean: 'cur', record: 'todo', ready: 'todo',
  });
  assert.equal('clean' in steps(run(false, parts)), false);
});

test('recording starts from the first part', () => {
  const view = run(true, { status: 'cleaning' }, parts);
  assert.equal(view.status, 'Cutting part\u00a01\u00a0of\u00a03');
  assert.deepEqual(steps(view), { read: 'ok', clean: 'ok', record: 'cur', ready: 'todo' });
  assert.equal(view.cutting, 0);
});

test('a finished chunk means the next part is being cut', () => {
  const view = run(false, parts, { chunk: 2, total: 3 });
  assert.equal(view.status, 'Cutting part\u00a03\u00a0of\u00a03');
  assert.equal(view.done, 2);
  assert.equal(view.cutting, 2);
});

test('after the last chunk nothing is being cut', () => {
  const view = run(false, parts, { chunk: 3, total: 3 });
  assert.equal(view.status, 'Finishing the record');
  assert.equal(view.cutting, null);
  assert.deepEqual(steps(view), { read: 'ok', record: 'ok', ready: 'cur' });
});

test('done completes every step', () => {
  const view = run(false, parts, { chunk: 3, total: 3 }, { done: true });
  assert.deepEqual(steps(view), { read: 'ok', record: 'ok', ready: 'ok' });
});

test('words are counted again when the cleaned text arrives', () => {
  assert.equal(run(true).meta, 'a.pdf, 6 words. Each part is about 500 characters.');
  assert.equal(run(true, { parts: ['one two three'] }).meta, 'a.pdf, 3 words.');
});

test('a long file name is shortened', () => {
  const job = { filename: `${'a'.repeat(200)}.pdf`, words: 1, parts: ['One.'], cleanup: false };
  assert.equal(describe(startCutting(job)).meta, `${'a'.repeat(47)}…, 1 word.`);
});
