import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { publishActivityCreated } from '../src/lib/events.js';
import { DEFAULT_USER_ID } from '../src/middleware/currentUser.js';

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

const makeActivity = (id) => ({
  id,
  source: 'garminwellness',
  type: 'run',
  startedAt: '2026-08-31T10:22:47.000Z',
  durationSec: 2075, // -> 35 min
  name: 'Running',
});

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

function parseFrame(frame) {
  const id = /^id: (\d+)$/m.exec(frame)?.[1];
  const data = /^data: (.*)$/m.exec(frame)?.[1];
  return { id: Number(id), data: JSON.parse(data) };
}

test('pushes a summary-shaped `activity` event to a connected client', async () => {
  const ac = new AbortController();
  const res = await fetch(`${baseUrl}/api/activities/stream`, {
    signal: ac.signal,
  });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/event-stream/);

  // Connection is open and the listener attached once fetch() resolved.
  publishActivityCreated(DEFAULT_USER_ID, makeActivity('fs_live_1'));

  const frame = await readActivityFrame(res, ac.signal);
  ac.abort();

  const { data } = parseFrame(frame);
  assert.deepEqual(data, {
    id: 'fs_live_1',
    startedAt: '2026-08-31T10:22:47.000Z',
    type: 'run',
    name: 'Running',
    durationMin: 35,
  });
});

test('replays events missed while disconnected via Last-Event-ID', async () => {
  // First connection: receive one event and note its id.
  const ac1 = new AbortController();
  const res1 = await fetch(`${baseUrl}/api/activities/stream`, {
    signal: ac1.signal,
  });
  publishActivityCreated(DEFAULT_USER_ID, makeActivity('fs_seen'));
  const seen = parseFrame(await readActivityFrame(res1, ac1.signal));
  ac1.abort();

  // While nobody is listening, another activity is synced.
  publishActivityCreated(DEFAULT_USER_ID, makeActivity('fs_missed'));

  // Reconnect with the last id we saw — the missed one should be replayed.
  const ac2 = new AbortController();
  const res2 = await fetch(`${baseUrl}/api/activities/stream`, {
    signal: ac2.signal,
    headers: { 'Last-Event-ID': String(seen.id) },
  });
  const replayed = parseFrame(await readActivityFrame(res2, ac2.signal));
  ac2.abort();

  assert.equal(replayed.data.id, 'fs_missed');
  assert.equal(replayed.id, seen.id + 1);
});
