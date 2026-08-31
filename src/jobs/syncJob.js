import { config } from '../config/index.js';
import { logger } from '../lib/logger.js';
import { DEFAULT_USER_ID } from '../middleware/currentUser.js';
import { activitiesService } from '../modules/activities/activities.service.js';

/**
 * Background sync loop.
 *
 * Pulls new activities from FitnessSyncer on an interval so the API can always
 * serve from local storage — fast, and resilient to upstream downtime. Runs are
 * serialised (no overlap) and failures are logged but never crash the process.
 *
 * For a single user we sync DEFAULT_USER_ID. For multi-user, iterate over every
 * user that has a stored token.
 */
let intervalTimer = null;
let kickoffTimer = null;
let running = false;

async function runOnce() {
  if (running) {
    logger.warn('sync tick skipped: previous run still in progress');
    return;
  }
  running = true;
  try {
    await activitiesService.syncFromFitnessSyncer(DEFAULT_USER_ID);
  } catch (err) {
    if (err?.code === 'NOT_CONNECTED') {
      logger.info('sync tick skipped: no FitnessSyncer account connected');
    } else {
      logger.error({ err }, 'sync tick failed');
    }
  } finally {
    running = false;
  }
}

export function startSyncJob() {
  if (!config.sync.enabled) {
    logger.info('sync job disabled (SYNC_ENABLED=false)');
    return;
  }
  logger.info({ intervalMs: config.sync.intervalMs }, 'starting sync job');
  // Kick off shortly after boot, then on the configured interval.
  kickoffTimer = setTimeout(runOnce, 5_000);
  intervalTimer = setInterval(runOnce, config.sync.intervalMs);
  kickoffTimer.unref?.();
  intervalTimer.unref?.();
}

export function stopSyncJob() {
  if (kickoffTimer) clearTimeout(kickoffTimer);
  if (intervalTimer) clearInterval(intervalTimer);
  kickoffTimer = null;
  intervalTimer = null;
}
