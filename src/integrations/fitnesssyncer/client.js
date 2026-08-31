import { config } from '../../config/index.js';
import { request } from '../../lib/httpClient.js';
import { getAccessToken } from './oauth.js';

/**
 * Thin client over the FitnessSyncer provider API.
 *
 * Base URL: https://api.fitnesssyncer.com/api
 *   GET /providers/sources/                    -> { items: [ source, ... ] }
 *   GET /providers/sources/{id}/items/         -> { items: [ activity, ... ] }
 *      query: startDate, endDate (ms since epoch), offset (0), limit (max 100),
 *             summary (boolean)
 *
 * Every method needs a userId so the right stored OAuth token is used.
 * Responses are returned raw; normalisation into the Treni domain model happens
 * in the activities module, not here.
 */
const ITEMS_MAX_LIMIT = 100;

function apiUrl(path, query) {
  const base = config.fitnessSyncer.apiBaseUrl.replace(/\/$/, '');
  const url = new URL(base + path);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }
  }
  return url.toString();
}

async function authedGet(userId, path, query) {
  const accessToken = await getAccessToken(userId);
  return request(apiUrl(path, query), {
    method: 'GET',
    headers: {
      authorization: `Bearer ${accessToken}`,
      accept: 'application/json',
    },
  });
}

export const fitnessSyncerClient = {
  listSources(userId) {
    return authedGet(userId, '/providers/sources/');
  },

  /**
   * @param {string} userId
   * @param {string} sourceId
   * @param {{ offset?: number, limit?: number, startDate?: number, endDate?: number }} [opts]
   *        startDate/endDate are unix epoch milliseconds.
   */
  listItems(userId, sourceId, opts = {}) {
    return authedGet(userId, `/providers/sources/${sourceId}/items/`, {
      offset: opts.offset ?? 0,
      limit: Math.min(opts.limit ?? ITEMS_MAX_LIMIT, ITEMS_MAX_LIMIT),
      startDate: opts.startDate,
      endDate: opts.endDate,
    });
  },

  getItem(userId, sourceId, itemId) {
    return authedGet(
      userId,
      `/providers/sources/${sourceId}/items/${itemId}/`,
    );
  },
};
