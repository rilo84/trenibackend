import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';

let server;
let baseUrl;

before(async () => {
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

/** Read SSE frames until one is an `activity` event; return that frame. */
async function readActivityFrame(res, signal) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) return null;
      buffer += decoder.decode(value, { stream: true });
      let sep;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        if (frame.includes('event: activity')) return frame;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return null;
}

test('POST /test-event pushes a summary-shaped activity onto the stream', async () => {
  const ac = new AbortController();
  const stream = await fetch(`${baseUrl}/api/activities/stream`, {
    signal: ac.signal,
  });
  assert.equal(stream.status, 200);

  const res = await fetch(`${baseUrl}/api/activities/test-event`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Test walk', type: 'walk', durationMin: 12 }),
  });
  assert.equal(res.status, 202);
  const { data } = await res.json();
  assert.deepEqual(Object.keys(data).sort(), [
    'durationMin',
    'id',
    'name',
    'startedAt',
    'type',
  ]);
  assert.equal(data.name, 'Test walk');
  assert.equal(data.type, 'walk');
  assert.equal(data.durationMin, 12);
  assert.ok(data.id.startsWith('test_'));

  const frame = await readActivityFrame(stream, ac.signal);
  ac.abort();
  assert.match(frame, /event: activity/);
  const payload = JSON.parse(/^data: (.*)$/m.exec(frame)[1]);
  assert.equal(payload.id, data.id);
  assert.equal(payload.name, 'Test walk');
});

test('POST /test-event rejects a bad body with 400', async () => {
  const res = await fetch(`${baseUrl}/api/activities/test-event`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ durationMin: -5 }),
  });
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error.code, 'bad_request');
});
