import { EventEmitter } from 'node:events';

/**
 * In-process event bus.
 *
 * The sync path publishes here when it stores an activity it hadn't seen
 * before; the SSE endpoint (`/api/activities/stream`) subscribes and pushes the
 * news to connected frontends.
 *
 * In-process only — fine for a single instance. For multiple instances, back
 * this with Redis pub/sub (or similar) so an event on one node reaches SSE
 * clients on another.
 */
export const events = new EventEmitter();
// One listener is added per open SSE connection; don't warn on many.
events.setMaxListeners(0);

export const ACTIVITY_CREATED = 'activity.created';

/**
 * @param {string} userId
 * @param {import('../modules/activities/activity.model.js').Activity} activity
 */
export function publishActivityCreated(userId, activity) {
  events.emit(ACTIVITY_CREATED, { userId, activity });
}
