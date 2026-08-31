import { Router } from 'express';
import { config } from '../../config/index.js';

export const healthRouter = Router();

const startedAt = Date.now();

// GET /health  -> liveness + a little context. Cheap, no external calls.
healthRouter.get('/', (_req, res) => {
  res.json({
    status: 'ok',
    env: config.env,
    uptimeSec: Math.round((Date.now() - startedAt) / 1000),
    fitnessSyncerConfigured: config.fitnessSyncer.isConfigured,
    time: new Date().toISOString(),
  });
});
