import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  fromFitnessSyncerItem,
  toActivitySummary,
} from '../src/modules/activities/activity.model.js';

test('normalises a FitnessSyncer run item into the Treni model', () => {
  const startMs = Date.UTC(2026, 7, 30, 6, 15, 0);
  const activity = fromFitnessSyncerItem(
    {
      itemId: 'abc123',
      activity: 'Running',
      date: startMs,
      duration: 1830,
      distance: 5200,
      ascent: 40,
      heartRate: 152,
      calories: 410,
      name: 'Morning run',
    },
    { source: 'Garmin' },
  );

  assert.equal(activity.id, 'fs_abc123');
  assert.equal(activity.source, 'garmin');
  assert.equal(activity.type, 'run');
  assert.equal(activity.startedAt, new Date(startMs).toISOString());
  assert.equal(activity.durationSec, 1830);
  assert.equal(activity.distanceM, 5200);
  assert.equal(activity.avgHeartRate, 152);
});

test('unknown sport falls through as a slug, missing numbers are undefined', () => {
  const activity = fromFitnessSyncerItem({
    id: 'x',
    type: 'Kite Surfing',
    date: Date.now(),
  });
  assert.equal(activity.type, 'kite_surfing');
  assert.equal(activity.distanceM, undefined);
  assert.equal(activity.calories, undefined);
});

test('toActivitySummary keeps only the frontend fields and rounds minutes', () => {
  const full = fromFitnessSyncerItem(
    {
      itemId: '24181758716',
      activity: 'Running',
      date: Date.UTC(2026, 7, 31, 10, 22, 47),
      duration: 2075, // 34.58 min -> 35
      title: 'Running',
      distance: 5200,
    },
    { source: 'GarminWellness' },
  );

  assert.deepEqual(toActivitySummary(full), {
    id: 'fs_24181758716',
    startedAt: '2026-08-31T10:22:47.000Z',
    type: 'run',
    name: 'Running',
    durationMin: 35,
  });
});

test('toActivitySummary: sub-minute duration rounds to 0, missing name is null', () => {
  const summary = toActivitySummary({
    id: 'fs_1',
    startedAt: '2026-08-31T10:22:47.000Z',
    type: 'run',
    durationSec: 3.361,
  });
  assert.equal(summary.durationMin, 0);
  assert.equal(summary.name, null);
});
