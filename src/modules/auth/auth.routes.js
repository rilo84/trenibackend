import { randomBytes } from 'node:crypto';
import { Router } from 'express';
import { config } from '../../config/index.js';
import { ApiError } from '../../lib/ApiError.js';
import { asyncHandler } from '../../lib/asyncHandler.js';
import { logger } from '../../lib/logger.js';
import {
  buildAuthorizeUrl,
  exchangeCode,
} from '../../integrations/fitnesssyncer/oauth.js';
import { currentUser } from '../../middleware/currentUser.js';

export const authRouter = Router();

authRouter.use(currentUser);

/**
 * CSRF protection for the OAuth redirect: we mint a random `state`, remember it,
 * and reject the callback if it doesn't come back unchanged.
 *
 * In-memory is fine for a single-user local setup; move to a signed cookie or
 * session store when the app is multi-user or runs multiple instances.
 */
const pendingStates = new Map(); // state -> { userId, createdAt }
const STATE_TTL_MS = 10 * 60 * 1000;

function rememberState(userId) {
  const state = randomBytes(16).toString('hex');
  pendingStates.set(state, { userId, createdAt: Date.now() });
  return state;
}

function consumeState(state) {
  const entry = pendingStates.get(state);
  if (!entry) return null;
  pendingStates.delete(state);
  if (Date.now() - entry.createdAt > STATE_TTL_MS) return null;
  return entry;
}

// GET /auth/fitnesssyncer  -> 302 to the FitnessSyncer consent screen
authRouter.get(
  '/fitnesssyncer',
  asyncHandler(async (req, res) => {
    if (!config.fitnessSyncer.isConfigured) {
      throw ApiError.badRequest('FitnessSyncer OAuth is not configured');
    }
    const state = rememberState(req.userId);
    res.redirect(buildAuthorizeUrl({ state }));
  }),
);

// GET /auth/fitnesssyncer/callback?code=&state=
authRouter.get(
  '/fitnesssyncer/callback',
  asyncHandler(async (req, res) => {
    const { code, state, error, error_description: errorDescription } = req.query;

    if (error) {
      throw ApiError.badRequest(`FitnessSyncer denied authorization: ${error}`, {
        details: errorDescription,
      });
    }
    if (!code || !state) {
      throw ApiError.badRequest('Missing code or state');
    }

    const entry = consumeState(String(state));
    if (!entry) throw ApiError.badRequest('Invalid or expired state');

    await exchangeCode({ code: String(code), userId: entry.userId });
    logger.info({ userId: entry.userId }, 'OAuth callback handled');

    // Bounce back to the frontend; make the target configurable later.
    const target = config.corsOrigins[0] ?? '/';
    res.redirect(`${target}?connected=fitnesssyncer`);
  }),
);

/**
 * POST /auth/fitnesssyncer/code   body: { "code": "..." }
 *
 * Out-of-band code entry for FitnessSyncer **personal applications**, whose
 * redirect_uri is hard-coded to personal.fitnesssyncer.com and never reaches
 * this server. Flow: open `/auth/fitnesssyncer` in a browser, authorize, then
 * copy the `code` query parameter from the resulting URL and post it here.
 *
 * No `state` check is possible on this path (there is no round-trip through our
 * server); acceptable for the current single-user setup.
 */
authRouter.post(
  '/fitnesssyncer/code',
  asyncHandler(async (req, res) => {
    const code = req.body?.code;
    if (typeof code !== 'string' || code.trim() === '') {
      throw ApiError.badRequest('Body must be { "code": "<authorization code>" }');
    }
    await exchangeCode({ code: code.trim(), userId: req.userId });
    res.status(200).json({ data: { connected: true } });
  }),
);
