import assert from 'node:assert/strict';
import test from 'node:test';
import { checkFile, followJob, latestOnly, readReply, BUSY, LOST, TOO_LARGE } from '../static/scripts/upload.js';

const MB = 1024 * 1024;

test('accepts supported files whatever the case of the extension', () => {
  assert.equal(checkFile({ name: 'a.PDF', size: 16 * MB }), null);
});

test('rejects unsupported and oversized files', () => {
  assert.match(checkFile({ name: 'a.png', size: 1 }), /PDF, DOCX or TXT/);
  assert.match(checkFile({ name: 'pdf', size: 1 }), /PDF, DOCX or TXT/);
  assert.equal(checkFile({ name: 'a.pdf', size: 16 * MB + 1 }), TOO_LARGE);
});

test('reads a successful reply', async () => {
  assert.deepEqual(await readReply(Response.json({ job_id: 'x' }, { status: 202 })), { job_id: 'x' });
});

test('uses the message of a rejected request', async () => {
  const reply = Response.json({ success: false, message: 'No text.' }, { status: 422 });
  await assert.rejects(readReply(reply), { message: 'No text.' });
});

test('explains a 413 sent as HTML', async () => {
  await assert.rejects(readReply(new Response('<h1>Too large</h1>', { status: 413 })), { message: TOO_LARGE });
});

test('never shows a reply that is not JSON', async () => {
  for (const status of [200, 500]) {
    await assert.rejects(readReply(new Response('<h1>Oops</h1>', { status })), /did not answer as expected/);
  }
});

test('only the latest call counts, even when the first ends last', async () => {
  const ends = {};
  const run = latestOnly((name) => new Promise((resolve, reject) => { ends[name] = { resolve, reject }; }));
  const first = run('first');
  const second = run('second');
  const third = run('third');
  ends.third.resolve('ok');
  ends.first.resolve('old');
  ends.second.reject(new Error('old failure'));
  assert.deepEqual(await third, { value: 'ok' });
  assert.equal(await first, null);
  assert.equal(await second, null);
});

test('a superseded call is told to stop', () => {
  const signals = [];
  const run = latestOnly((signal) => { signals.push(signal); return new Promise(() => {}); });
  run();
  run();
  assert.deepEqual(signals.map((signal) => signal.aborted), [true, false]);
});

class FakeSource {
  constructor(url) { this.url = url; FakeSource.last = this; }
  close() { this.closed = true; }
  send(event) { this.onmessage({ data: JSON.stringify(event) }); }
}
function follow() {
  const events = [];
  const finished = followJob('x', (event) => events.push(event), FakeSource);
  return { events, finished, source: FakeSource.last };
}

test('follows a job until it is done', async () => {
  const { events, finished, source } = follow();
  assert.equal(source.url, '/progress/x');
  source.send({ chunk: 1, total: 1 });
  source.send({ done: true });
  await finished;
  assert.deepEqual(events, [{ chunk: 1, total: 1 }, { done: true }]);
  assert.ok(source.closed);
});

test('a busy voice service has its own message and code', async () => {
  const { events, finished, source } = follow();
  source.send({ error: 'whatever', code: 'busy' });
  await assert.rejects(finished, { message: BUSY, code: 'busy' });
  assert.equal(BUSY, 'The voice service is busy. Try again in a minute, or play the sample.');
  assert.deepEqual(events, []);
  assert.ok(source.closed);
});

test('other failures keep the message of the server', async () => {
  const { finished, source } = follow();
  source.send({ error: 'The conversion failed.', code: 'failed' });
  await assert.rejects(finished, { message: 'The conversion failed.', code: 'failed' });
});

test('a lost connection stops instead of reconnecting', async () => {
  const { finished, source } = follow();
  source.onerror();
  await assert.rejects(finished, { message: LOST });
  assert.ok(source.closed);
});
