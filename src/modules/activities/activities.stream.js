import { EventEmitter } from 'node:events';
import { ACTIVITY_CREATED, events } from '../../lib/events.js';
import { logger } from '../../lib/logger.js';
import { toActivitySummary } from './activity.model.js';

/**
 * Server-Sent Events stream of new activities.
 *
 *   GET /api/activities/stream   ->  text/event-stream
 *
 * Each new activity is delivered as:
 *
 *   id: <monotonic>
 *   event: activity
 *   data: {"id":"fs_...","startedAt":"...","type":"run","name":"...","durationMin":34}
 *
 * The payload is exactly the `/api/activities/summary` shape. A short in-memory
 * replay buffer plus the `Last-Event-ID` header (sent automatically by the
 * browser's EventSource on reconnect) means a client that briefly drops its
 * connection doesn't miss an activity.
 */
const REPLAY_BUFFER_SIZE = 50;
const KEEPALIVE_MS = 25_000;

const fanout = new EventEmitter();
fanout.setMaxListeners(0);

const replay = []; // [{ id, userId, summary }]
let sequence = 0;

events.on(ACTIVITY_CREATED, ({ userId, activity }) => {
  sequence += 1;
  const entry = { id: sequence, userId, summary: toActivitySummary(activity) };
  replay.push(entry);
  if (replay.length > REPLAY_BUFFER_SIZE) replay.shift();
  fanout.emit('event', entry);
  logger.info(
    {
      userId,
      activityId: entry.summary.id,
      seq: sequence,
      clients: fanout.listenerCount('event'),
    },
    'activity fanned out to SSE clients',
  );
});

function writeEvent(res, entry) {
  res.write(`id: ${entry.id}\n`);
  res.write('event: activity\n');
  res.write(`data: ${JSON.stringify(entry.summary)}\n\n`);
}

export function activityStream(req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    // Tell nginx & friends not to buffer this response.
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 5000\n\n');
  res.flushHeaders?.();

  // Replay whatever this client missed since its last-seen event id.
  const lastEventId = Number(
    req.headers['last-event-id'] ?? req.query.lastEventId ?? 0,
  );
  if (Number.isFinite(lastEventId) && lastEventId > 0) {
    for (const entry of replay) {
      if (entry.id > lastEventId && entry.userId === req.userId) {
        writeEvent(res, entry);
      }
    }
  }

  const onEvent = (entry) => {
    if (entry.userId === req.userId) writeEvent(res, entry);
  };
  fanout.on('event', onEvent);

  const keepAlive = setInterval(() => res.write(': ping\n\n'), KEEPALIVE_MS);
  keepAlive.unref?.();

  logger.debug({ userId: req.userId }, 'SSE client connected');

  req.on('close', () => {
    clearInterval(keepAlive);
    fanout.off('event', onEvent);
    logger.debug({ userId: req.userId }, 'SSE client disconnected');
  });
}
