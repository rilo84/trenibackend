import { Router } from 'express';
import { activitiesRouter } from './modules/activities/activities.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { healthRouter } from './modules/health/health.routes.js';

/** Single place that mounts every feature router onto the app. */
export const apiRouter = Router();

apiRouter.use('/health', healthRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/api/activities', activitiesRouter);
