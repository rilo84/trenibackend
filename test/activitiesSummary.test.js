import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createApp } from '../src/app.js';
import { DEFAULT_USER_ID } from '../src/middleware/currentUser.js';
import { activityRepository } from '../src/modules/activities/activity.repository.js';

let server;
let baseUrl;

const seed = [
  {
    id: 'fs_old',
    source: 'garminwellness',
    type: 'run',
    startedAt: '2026-07-01T08:00:00.000Z',
    durationSec: 1800,
    name: 'July run',
  },
  {
    id: 'fs_mid',
    source: 'garminwellness',
    type: 'ride',
    startedAt: '2026-08-15T17:30:00.000Z',
    durationSec: 4000,
    name: 'August ride',
  },
  {
    id: 'fs_new',
    source: 'garminwellness',
    type: 'run',
    startedAt: '2026-08-31T10:22:47.000Z',
    durationSec: 3.361,
    name: 'Running',
  },
];

before(async () => {
  await activityRepository.upsertMany(DEFAULT_USER_ID, seed);
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(() => server?.close());

test('returns trimmed summaries, newest first, no `raw`', async () => {
  const res = await fetch(`${baseUrl}/api/activities/summary`);
  assert.equal(res.status, 200);
  const body = await res.json();

  assert.equal(body.count, 3);
  assert.deepEqual(Object.keys(body.data[0]).sort(), [
    'durationMin',
    'id',
    'name',
    'startedAt',
    'type',
  ]);
  assert.deepEqual(
    body.data.map((a) => a.id),
    ['fs_new', 'fs_mid', 'fs_old'],
  );
  assert.deepEqual(body.data[0], {
    id: 'fs_new',
    startedAt: '2026-08-31T10:22:47.000Z',
    type: 'run',
    name: 'Running',
    durationMin: 0,
  });
  assert.equal(body.data[1].durationMin, 67);
});

test('?from= filters inclusively on startedAt', async () => {
  const res = await fetch(
    `${baseUrl}/api/activities/summary?from=2026-08-15T17:30:00.000Z`,
  );
  const body = await res.json();
  assert.deepEqual(
    body.data.map((a) => a.id),
    ['fs_new', 'fs_mid'],
  );
});

test('?from= accepts a bare calendar date', async () => {
  const res = await fetch(`${baseUrl}/api/activities/summary?from=2026-08-20`);
  const body = await res.json();
  assert.deepEqual(
    body.data.map((a) => a.id),
    ['fs_new'],
  );
});

test('?type= filters by sport', async () => {
  const res = await fetch(`${baseUrl}/api/activities/summary?type=run`);
  const body = await res.json();
  assert.deepEqual(
    body.data.map((a) => a.id),
    ['fs_new', 'fs_old'],
  );
});

test('a bad from value is a 400', async () => {
  const res = await fetch(`${baseUrl}/api/activities/summary?from=last-week`);
  assert.equal(res.status, 400);
  const body = await res.json();
  assert.equal(body.error.code, 'bad_request');
});

test('/summary is not swallowed by the /:id route', async () => {
  const res = await fetch(`${baseUrl}/api/activities/summary`);
  const body = await res.json();
  // The /:id handler would 404 with "No activity summary"; the summary handler
  // returns an array instead.
  assert.ok(Array.isArray(body.data));
});
