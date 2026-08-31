import { z } from 'zod';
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
};
