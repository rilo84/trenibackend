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
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(() => server?.close());

test('GET /health returns ok', async () => {
  const res = await fetch(`${baseUrl}/health`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.status, 'ok');
  assert.equal(typeof body.uptimeSec, 'number');
});

test('unknown route returns structured 404', async () => {
  const res = await fetch(`${baseUrl}/nope`);
  assert.equal(res.status, 404);
  const body = await res.json();
  assert.equal(body.error.code, 'not_found');
});

test('GET /api/activities returns an empty list by default', async () => {
  const res = await fetch(`${baseUrl}/api/activities`);
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { data: [], count: 0 });
});

test('bad query params are rejected with 400', async () => {
  const res = await fetch(`${baseUrl}/api/activities?limit=abc`);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error.code, 'bad_request');
});
