/**
 * The Treni domain model for a training activity.
 *
 * This is the shape the React app consumes. It is intentionally decoupled from
 * FitnessSyncer's payload so the upstream provider can change (or be replaced by
 * a direct Garmin/Strava integration) without touching the frontend.
 *
 * @typedef {Object} Activity
 * @property {string}  id            Stable Treni id (provider-prefixed).
 * @property {string}  source        e.g. "garmin", "fitbit", "polar".
 * @property {string}  type          Normalised sport, e.g. "run", "ride", "swim".
 * @property {string}  startedAt     ISO 8601 timestamp.
 * @property {number}  durationSec   Moving/elapsed time in seconds.
 * @property {number=} distanceM     Distance in metres.
 * @property {number=} elevationGainM
 * @property {number=} avgHeartRate  bpm.
 * @property {number=} calories
 * @property {string=} name          Human-readable title.
 * @property {object}  raw           Original provider payload, for debugging.
 */

const TYPE_MAP = {
  running: 'run',
  run: 'run',
  cycling: 'ride',
  biking: 'ride',
  ride: 'ride',
  swimming: 'swim',
  swim: 'swim',
  walking: 'walk',
  hiking: 'hike',
  strength_training: 'strength',
};

function normaliseType(rawType) {
  if (!rawType) return 'other';
  const key = String(rawType).toLowerCase().replace(/\s+/g, '_');
  return TYPE_MAP[key] ?? key;
}

function toIso(value) {
  if (value == null) return null;
  // FitnessSyncer item dates are usually unix epoch milliseconds.
  const asNumber = Number(value);
  const date = Number.isFinite(asNumber) ? new Date(asNumber) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Map one FitnessSyncer "item" to an Activity.
 * Field names below are best-effort against the documented item schema; verify
 * against a real payload and adjust the accessors in one place here.
 *
 * @param {object} item
 * @param {{ source?: string }} [ctx]
 * @returns {Activity}
 */
export function fromFitnessSyncerItem(item, ctx = {}) {
  const source = (ctx.source ?? item.providerType ?? 'unknown').toLowerCase();
  return {
    id: `fs_${item.itemId ?? item.id}`,
    source,
    type: normaliseType(item.activity ?? item.type),
    startedAt: toIso(item.date ?? item.startDate),
    durationSec: Number(item.duration ?? item.movingTime ?? 0),
    distanceM: numberOrUndefined(item.distance),
    elevationGainM: numberOrUndefined(item.ascent ?? item.elevationGain),
    avgHeartRate: numberOrUndefined(item.heartRate ?? item.avgHeartRate),
    calories: numberOrUndefined(item.calories),
    name: item.name ?? item.title ?? undefined,
    raw: item,
  };
}

function numberOrUndefined(value) {
  const n = Number(value);
  return Number.isFinite(n) && n !== 0 ? n : undefined;
}

/**
 * Trimmed projection of an Activity for list views in the frontend: identity,
 * when, what, and duration in whole minutes. Drops `raw` and every metric the
 * list doesn't need.
 *
 * @typedef {Object} ActivitySummary
 * @property {string}      id
 * @property {string}      startedAt   ISO 8601.
 * @property {string}      type        Normalised sport.
 * @property {string|null} name
 * @property {number}      durationMin Duration rounded to the nearest minute.
 *
 * @param {Activity} activity
 * @returns {ActivitySummary}
 */
export function toActivitySummary(activity) {
  return {
    id: activity.id,
    startedAt: activity.startedAt,
    type: activity.type,
    name: activity.name ?? null,
    durationMin: Math.round((Number(activity.durationSec) || 0) / 60),
  };
}
