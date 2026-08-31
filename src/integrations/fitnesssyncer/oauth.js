import { config } from '../../config/index.js';
import { request } from '../../lib/httpClient.js';
import { logger } from '../../lib/logger.js';
import { tokenStore } from './tokenStore.js';

/**
 * FitnessSyncer OAuth 2.0 (authorization code grant).
 *
 * Endpoints (from the FitnessSyncer developer docs):
 *   authorize: https://www.fitnesssyncer.com/api/oauth/authorize
 *   token:     https://api.fitnesssyncer.com/api/oauth/access_token
 * Note the different hosts. Both are overridable via env.
 *
 * Flow:
 *   1. Send the browser to buildAuthorizeUrl() with a random `state`.
 *   2. FitnessSyncer redirects to the registered redirect_uri with `?code&state`.
 *      - Standard app: that's our /auth/fitnesssyncer/callback endpoint.
 *      - Personal app: the redirect_uri is hard-coded (personal.fitnesssyncer.com);
 *        read `code` from the browser URL bar and POST it to
 *        /auth/fitnesssyncer/code.
 *   3. exchangeCode() trades the code for tokens; we persist them per user.
 *   4. getAccessToken() returns a valid access token, refreshing on demand.
 */

// Refresh a bit early so an in-flight request never races the expiry.
const EXPIRY_SKEW_MS = 60_000;

function assertConfigured() {
  if (!config.fitnessSyncer.isConfigured) {
    throw new Error(
      'FitnessSyncer OAuth is not configured. Set FITNESSSYNCER_CLIENT_ID, ' +
        'FITNESSSYNCER_CLIENT_SECRET and FITNESSSYNCER_REDIRECT_URI.',
    );
  }
}

export function buildAuthorizeUrl({ state, scope = config.fitnessSyncer.scopes }) {
  assertConfigured();
  const url = new URL(config.fitnessSyncer.authorizeUrl);
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: config.fitnessSyncer.clientId,
    redirect_uri: config.fitnessSyncer.redirectUri,
    scope,
    state,
  }).toString();
  return url.toString();
}

function toStoredTokens(payload) {
  // FitnessSyncer returns expires_in as "seconds since the epoch when the token
  // expires" — i.e. an absolute timestamp, not a duration. Guard for both.
  const rawExpiry = Number(payload.expires_in ?? 0);
  const nowSec = Date.now() / 1000;
  const expiresAt =
    rawExpiry > nowSec
      ? rawExpiry * 1000 // absolute epoch seconds
      : Date.now() + (rawExpiry || 3600) * 1000; // fallback: treat as duration

  return {
    accessToken: payload.access_token,
    refreshToken: payload.refresh_token,
    expiresAt,
  };
}

async function postToken(params) {
  return request(config.fitnessSyncer.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
}

export async function exchangeCode({ code, userId }) {
  assertConfigured();
  const payload = await postToken({
    grant_type: 'authorization_code',
    code,
    client_id: config.fitnessSyncer.clientId,
    client_secret: config.fitnessSyncer.clientSecret,
    redirect_uri: config.fitnessSyncer.redirectUri,
  });

  const tokens = toStoredTokens(payload);
  await tokenStore.set(userId, tokens);
  logger.info({ userId }, 'FitnessSyncer account connected');
  return tokens;
}

async function refresh({ userId, refreshToken }) {
  const payload = await postToken({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: config.fitnessSyncer.clientId,
    client_secret: config.fitnessSyncer.clientSecret,
    redirect_uri: config.fitnessSyncer.redirectUri,
  });

  const tokens = toStoredTokens(payload);
  // Some providers omit refresh_token on refresh; keep the previous one.
  if (!tokens.refreshToken) tokens.refreshToken = refreshToken;
  await tokenStore.set(userId, tokens);
  logger.debug({ userId }, 'refreshed FitnessSyncer access token');
  return tokens;
}

/**
 * Returns a currently-valid access token for the user, refreshing if needed.
 * Throws an error tagged `code: 'NOT_CONNECTED'` if no account is linked.
 */
export async function getAccessToken(userId) {
  const stored = await tokenStore.get(userId);
  if (!stored) {
    const error = new Error('FitnessSyncer account not connected');
    error.code = 'NOT_CONNECTED';
    throw error;
  }

  const stillValid = stored.expiresAt - EXPIRY_SKEW_MS > Date.now();
  if (stillValid) return stored.accessToken;

  const refreshed = await refresh({
    userId,
    refreshToken: stored.refreshToken,
  });
  return refreshed.accessToken;
}
