import { Router } from 'express';
import { currentUser } from '../../middleware/currentUser.js';
import { activitiesController } from './activities.controller.js';
import { activityStream } from './activities.stream.js';

export const activitiesRouter = Router();

activitiesRouter.use(currentUser);

// GET  /api/activities            list, with ?type=&from=&to=&limit=&offset=
// GET  /api/activities/summary    trimmed list (id, startedAt, type, name,
//                                 durationMin), all from ?from= onward
// GET  /api/activities/stream     Server-Sent Events: one `activity` event
//                                 (summary shape) per newly synced activity
// GET  /api/activities/:id        single activity
// POST /api/activities/sync       trigger an incremental pull from FitnessSyncer
// POST /api/activities/test-event dev only (404 in production): emit a synthetic
//                                 `activity` on the SSE stream
//
// The literal paths are declared before `/:id` so they aren't captured by the
// param route.
activitiesRouter.get('/', activitiesController.list);
activitiesRouter.get('/summary', activitiesController.summary);
activitiesRouter.get('/stream', activityStream);
activitiesRouter.post('/sync', activitiesController.sync);
activitiesRouter.post('/test-event', activitiesController.testEvent);
activitiesRouter.get('/:id', activitiesController.getById);
