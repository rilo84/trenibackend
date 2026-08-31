import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitnessSyncerClient } from '../src/integrations/fitnesssyncer/client.js';
import { HttpError } from '../src/lib/httpClient.js';
import { activityRepository } from '../src/modules/activities/activity.repository.js';
import { activitiesService } from '../src/modules/activities/activities.service.js';

// Seed one activity so the sync is incremental (has a startDate), not a backfill.
async function seed(userId) {
  await activityRepository.upsertMany(userId, [
    {
      id: `${userId}-seed`,
      source: 'garmin',
      type: 'run',
      startedAt: new Date(Date.now() - 3 * 24 * 3600_000).toISOString(),
      durationSec: 1800,
      raw: {},
    },
  ]);
}

function upstream400(errorCode, description) {
  return new HttpError('GET https://api.fitnesssyncer.com/... -> 400', {
    status: 400,
    method: 'GET',
    url: 'https://api.fitnesssyncer.com/...',
    body: { error: errorCode, error_description: description },
  });
}

test('StartAfterEnd from listItems -> sync completes, nothing imported', async (t) => {
  const userId = 'sae-user';
  await seed(userId);

  t.mock.method(fitnessSyncerClient, 'listSources', async () => ({
    items: [{ id: 'src-1', providerType: 'garmin' }],
  }));
  t.mock.method(fitnessSyncerClient, 'listItems', async () => {
    throw upstream400('StartAfterEnd', 'Start date is after end date');
  });

  const result = await activitiesService.syncFromFitnessSyncer(userId);
  assert.deepEqual(result, { imported: 0, sources: 1, created: [] });
});

test('incremental sync sends an explicit endDate strictly after startDate', async (t) => {
  const userId = 'enddate-user';
  await seed(userId);

  t.mock.method(fitnessSyncerClient, 'listSources', async () => ({
    items: [{ id: 'src-1', providerType: 'garmin' }],
  }));
  const calls = [];
  t.mock.method(fitnessSyncerClient, 'listItems', async (_userId, _sourceId, opts) => {
    calls.push(opts);
    return { items: [] };
  });

  await activitiesService.syncFromFitnessSyncer(userId);
  assert.equal(calls.length, 1);
  assert.equal(typeof calls[0].endDate, 'number');
  assert.ok(calls[0].endDate > calls[0].startDate);
});

test('a non-StartAfterEnd 400 still fails the sync', async (t) => {
  const userId = 'other-400-user';
  await seed(userId);

  t.mock.method(fitnessSyncerClient, 'listSources', async () => ({
    items: [{ id: 'src-1', providerType: 'garmin' }],
  }));
  t.mock.method(fitnessSyncerClient, 'listItems', async () => {
    throw upstream400('InvalidSource', 'Unknown source id');
  });

  await assert.rejects(
    activitiesService.syncFromFitnessSyncer(userId),
    (err) => err instanceof HttpError && err.status === 400,
  );
});
