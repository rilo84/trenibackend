import assert from 'node:assert/strict';
import { test } from 'node:test';
import { config } from '../src/config/index.js';
import { activityRepository } from '../src/modules/activities/activity.repository.js';
import { incrementalStartDate } from '../src/modules/activities/activities.service.js';

const user = (name) => `test-${name}`;

test('no stored activities -> undefined (full sync)', async () => {
  assert.equal(await incrementalStartDate(user('empty')), undefined);
});

test('normal case: newest timestamp minus the overlap window', async () => {
  const u = user('past');
  const newest = Date.now() - 10 * 24 * 3600_000; // 10 days ago
  await activityRepository.upsertMany(u, [
    { id: 'a', startedAt: new Date(newest).toISOString(), durationSec: 60 },
    {
      id: 'b',
      startedAt: new Date(newest - 3600_000).toISOString(),
      durationSec: 60,
    },
  ]);

  assert.equal(
    await incrementalStartDate(u),
    newest - config.sync.overlapMs,
  );
});

test('a just-recorded (near-now / future-clocked) activity never yields a startDate in the future', async () => {
  const u = user('future');
  const newest = Date.now() + 5 * 60_000; // clock 5 min ahead
  await activityRepository.upsertMany(u, [
    { id: 'c', startedAt: new Date(newest).toISOString(), durationSec: 5 },
  ]);

  const startDate = await incrementalStartDate(u);
  assert.ok(startDate < Date.now(), 'startDate must be strictly in the past');
  // With the default 48h overlap it lands ~48h back, well clear of the boundary.
  assert.ok(startDate <= Date.now() - 60_000);
});
