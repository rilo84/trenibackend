import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { HttpError, request } from '../src/lib/httpClient.js';

/**
 * Spins up a tiny HTTP server whose behaviour is driven by a per-test handler,
 * so we can exercise retry/backoff/timeout without touching the network.
 */
let server;
let baseUrl;
let handler;

before(async () => {
  server = createServer((req, res) => handler(req, res));
  await new Promise((resolve) => server.listen(0, resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('retries on 503 then succeeds', async () => {
  let calls = 0;
  handler = (_req, res) => {
    calls += 1;
    if (calls < 3) {
      res.writeHead(503);
      res.end('busy');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true }));
  };

  const body = await request(`${baseUrl}/`, {
    maxRetries: 3,
    retryBaseDelayMs: 1,
  });
  assert.deepEqual(body, { ok: true });
  assert.equal(calls, 3);
});

test('gives up after maxRetries and throws HttpError', async () => {
  handler = (_req, res) => {
    res.writeHead(500);
    res.end('nope');
  };

  await assert.rejects(
    () => request(`${baseUrl}/`, { maxRetries: 2, retryBaseDelayMs: 1 }),
    (err) => {
      assert.ok(err instanceof HttpError);
      assert.equal(err.status, 500);
      return true;
    },
  );
});

test('does not retry a 400', async () => {
  let calls = 0;
  handler = (_req, res) => {
    calls += 1;
    res.writeHead(400);
    res.end('bad');
  };

  await assert.rejects(() =>
    request(`${baseUrl}/`, { maxRetries: 3, retryBaseDelayMs: 1 }),
  );
  assert.equal(calls, 1);
});

test('times out slow responses and retries', async () => {
  let calls = 0;
  handler = (_req, res) => {
    calls += 1;
    if (calls === 1) {
      setTimeout(() => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end('{}');
      }, 200);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ recovered: true }));
  };

  const body = await request(`${baseUrl}/`, {
    timeoutMs: 50,
    maxRetries: 2,
    retryBaseDelayMs: 1,
  });
  assert.deepEqual(body, { recovered: true });
  assert.equal(calls, 2);
});
