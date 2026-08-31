import { randomUUID } from 'node:crypto';
import { config } from '../../config/index.js';
import { fitnessSyncerClient } from '../../integrations/fitnesssyncer/client.js';
import { publishActivityCreated } from '../../lib/events.js';
import { HttpError } from '../../lib/httpClient.js';
import { logger } from '../../lib/logger.js';
import {
  fromFitnessSyncerItem,
  toActivitySummary,
} from './activity.model.js';
import { activityRepository } from './activity.repository.js';

const PAGE_SIZE = 50;

// Never ask FitnessSyncer for a window that starts within this margin of "now":
// it 400s ("StartAfterEnd") whenever startDate > its server-side end (= now).
const START_DATE_SAFETY_MS = 60_000;

/**
 * The `startDate` to hand FitnessSyncer for an incremental pull.
 *   - first sync (nothing stored): undefined -> pull everything
 *   - otherwise: newest stored timestamp minus the configured overlap, and
 *     clamped to strictly before now so a just-recorded activity whose clock is
 *     ahead of ours can't push the window into the future.
 */
export async function incrementalStartDate(userId) {
  const latest = await activityRepository.latestStartedAt(userId);
  if (!latest) return undefined;
  const withOverlap = latest - config.sync.overlapMs;
  return Math.max(0, Math.min(withOverlap, Date.now() - START_DATE_SAFETY_MS));
}

/**
 * Application logic for activities: reads go against our own store; the sync
 * path pulls from FitnessSyncer, normalises, and persists.
 */
export const activitiesService = {
  list(userId, filter) {
    return activityRepository.query(userId, filter);
  },

  /**
   * Every activity with `startedAt >= from` (all of them if `from` is omitted),
   * newest first, as trimmed summaries for the frontend list view.
   *
   * @param {string} userId
   * @param {{ from?: string, type?: string }} [filter]
   */
  async listSummary(userId, filter = {}) {
    const activities = await activityRepository.query(userId, {
      from: filter.from,
      type: filter.type,
      // no `limit` -> return the full range
    });
    return activities.map(toActivitySummary);
  },

  getById(userId, id) {
    return activityRepository.getById(userId, id);
  },

  /**
   * Incremental pull: for every connected source, page through items newer than
   * the most recent activity we already stored, normalise, and upsert.
   *
   * Activities that are genuinely new (an id we hadn't stored) are published on
   * the event bus so the SSE stream can notify the frontend — except on the
   * initial backfill (empty store), which would otherwise fire an event per
   * historical activity.
   *
   * @returns {Promise<{ imported: number, sources: number,
   *   created: import('./activity.model.js').ActivitySummary[] }>}
   */
  async syncFromFitnessSyncer(userId) {
    const startDate = await incrementalStartDate(userId);
    const isBackfill = startDate === undefined;
    // FitnessSyncer 400s with `StartAfterEnd` when `startDate` is past the
    // window's end — and the end defaults to *its* server clock, which we can't
    // see. Our `startDate` comes from stored timestamps and this host's clock,
    // so clock skew between here and FitnessSyncer (or a single future-dated
    // activity) can push it past their "now". Always send an explicit `endDate`
    // that is strictly after `startDate`, so their start-vs-end check runs
    // against values we control rather than their clock.
    const endDate = isBackfill
      ? undefined
      : Math.max(Date.now(), startDate + 1);
    logger.debug(
      { userId, startDate: startDate ?? null, endDate: endDate ?? null },
      isBackfill ? 'full sync (nothing stored yet)' : 'incremental sync',
    );
    const { items: sources = [] } = normaliseListResponse(
      await fitnessSyncerClient.listSources(userId),
    );

    let imported = 0;
    const createdSummaries = [];
    for (const source of sources) {
      const sourceId = source.id ?? source.sourceId;
      const sourceName = (source.providerType ?? source.type ?? 'unknown')
        .toString()
        .toLowerCase();

      for (let offset = 0; ; offset += PAGE_SIZE) {
        let response;
        try {
          response = await fitnessSyncerClient.listItems(userId, sourceId, {
            offset,
            limit: PAGE_SIZE,
            startDate,
            endDate,
          });
        } catch (err) {
          // A window entirely in FitnessSyncer's future (clock skew) means
          // "nothing new", not a failure — don't let it 502 the request or
          // crash the background job. Anything else propagates.
          if (isStartAfterEnd(err)) {
            logger.warn(
              { userId, sourceId, startDate, endDate },
              'FitnessSyncer rejected the sync window (StartAfterEnd); ' +
                'treating as no new items — check this host\'s clock vs FitnessSyncer',
            );
            break;
          }
          throw err;
        }

        const page = normaliseListResponse(response);
        if (page.items.length === 0) break;

        const activities = page.items.map((item) =>
          fromFitnessSyncerItem(item, { source: sourceName }),
        );
        const { created, written } = await activityRepository.upsertMany(
          userId,
          activities,
        );
        imported += written;

        for (const activity of created) {
          createdSummaries.push(toActivitySummary(activity));
          if (!isBackfill) publishActivityCreated(userId, activity);
        }

        if (page.items.length < PAGE_SIZE) break;
      }
    }

    logger.info(
      { userId, imported, created: createdSummaries.length, sources: sources.length },
      'FitnessSyncer sync complete',
    );
    return {
      imported,
      sources: sources.length,
      created: createdSummaries,
    };
  },

  /**
   * Dev-only: synthesise an activity and send it through the same path a real
   * newly-synced activity takes — persist it, then publish on the event bus so
   * `/api/activities/stream` fans it out. Exposed via
   * `POST /api/activities/test-event`, which the controller blocks in
   * production. Lets you exercise the SSE stream (and the frontend toast)
   * without waiting for real upstream data.
   *
   * @param {string} userId
   * @param {{ name?: string, type?: string, durationMin?: number,
   *   durationSec?: number, startedAt?: string }} [overrides]
   */
  async emitTestActivity(userId, overrides = {}) {
    const durationSec =
      overrides.durationSec ??
      (overrides.durationMin != null ? overrides.durationMin * 60 : 33 * 60);
    const activity = {
      id: `test_${randomUUID()}`,
      source: 'test',
      type: overrides.type ?? 'run',
      startedAt: overrides.startedAt ?? new Date().toISOString(),
      durationSec,
      name: overrides.name ?? 'Testaktivitet',
      raw: { synthetic: true },
    };
    await activityRepository.upsertMany(userId, [activity]);
    publishActivityCreated(userId, activity);
    logger.info({ userId, id: activity.id }, 'emitted synthetic test activity');
    return toActivitySummary(activity);
  },
};

/**
 * FitnessSyncer list endpoints have returned either a bare array or
 * `{ items: [...] }` depending on endpoint/version. Normalise both.
 */
function normaliseListResponse(response) {
  if (Array.isArray(response)) return { items: response };
  if (Array.isArray(response?.items)) return { items: response.items };
  return { items: [] };
}

/**
 * Does this error look like FitnessSyncer's `400 StartAfterEnd` — the response
 * when the requested `startDate` sits past the window's end? Matches the
 * documented `error` code, falling back to the human-readable description in
 * case the payload shape drifts.
 */
function isStartAfterEnd(err) {
  if (!(err instanceof HttpError) || err.status !== 400) return false;
  const body = err.responseBody;
  if (body?.error === 'StartAfterEnd') return true;
  const text =
    typeof body === 'string' ? body : (body?.error_description ?? '');
  return /start date is after end date/i.test(text);
}
