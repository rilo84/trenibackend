import { z } from 'zod';
import { config } from '../../config/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { activitiesService } from './activities.service.js';

const listQuerySchema = z.object({
  type: z.string().min(1).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

// Accept a full ISO 8601 timestamp or a bare calendar date (YYYY-MM-DD).
const fromParam = z
  .union([z.string().datetime({ offset: true }), z.string().date()])
  .optional();

const summaryQuerySchema = z.object({
  from: fromParam,
  type: z.string().min(1).optional(),
});

const testEventSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  type: z.string().min(1).max(40).optional(),
  durationMin: z.coerce.number().min(0).max(100_000).optional(),
  durationSec: z.coerce.number().min(0).max(6_000_000).optional(),
  startedAt: z.string().datetime({ offset: true }).optional(),
});

export const activitiesController = {
  list: asyncHandler(async (req, res) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const activities = await activitiesService.list(req.userId, parsed.data);
    res.json({ data: activities, count: activities.length });
  }),

  summary: asyncHandler(async (req, res) => {
    const parsed = summaryQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw ApiError.badRequest('Invalid query parameters', {
        details: parsed.error.flatten().fieldErrors,
      });
    }

    const activities = await activitiesService.listSummary(
      req.userId,
      parsed.data,
    );
    res.json({ data: activities, count: activities.length });
  }),

  getById: asyncHandler(async (req, res) => {
    const activity = await activitiesService.getById(req.userId, req.params.id);
    if (!activity) throw ApiError.notFound(`No activity ${req.params.id}`);
    res.json({ data: activity });
  }),

  sync: asyncHandler(async (req, res) => {
    const result = await activitiesService.syncFromFitnessSyncer(req.userId);
    res.status(202).json({ data: result });
  }),

  // Dev aid: push a synthetic `activity` onto the SSE stream. Invisible in
  // production (404) so it can't be triggered against a real deployment.
  testEvent: asyncHandler(async (req, res) => {
    if (config.isProduction) {
      throw ApiError.notFound(`Cannot ${req.method} ${req.originalUrl}`);
    }
    const parsed = testEventSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      throw ApiError.badRequest('Invalid test activity', {
        details: parsed.error.flatten().fieldErrors,
      });
    }
    const activity = await activitiesService.emitTestActivity(
      req.userId,
      parsed.data,
    );
    res.status(202).json({ data: activity });
  }),
};
