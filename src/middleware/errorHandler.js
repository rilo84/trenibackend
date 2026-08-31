import { config } from '../config/index.js';
import { ApiError } from '../lib/ApiError.js';
import { HttpError } from '../lib/httpClient.js';

/**
 * Terminal error middleware. Every failure funnels through here and leaves as a
 * consistent JSON envelope:
 *
 *   { "error": { "code": "not_found", "message": "...", "details"?: ... } }
 */
// `_next` is unused but required: Express only treats a 4-arg function as error
// middleware.
export function errorHandler(err, req, res, _next) {
  let status = 500;
  let body = { code: 'internal_error', message: 'Something went wrong' };

  if (err instanceof ApiError) {
    status = err.status;
    body = { code: err.code, message: err.message };
    if (err.details !== undefined) body.details = err.details;
  } else if (err instanceof HttpError) {
    // A failed upstream call is a bad gateway from the client's point of view.
    status = 502;
    body = { code: 'upstream_error', message: 'Upstream request failed' };
    // Surface what the upstream actually said — invaluable for debugging a 4xx
    // from FitnessSyncer. Kept out of production responses.
    if (!config.isProduction) {
      body.upstream = {
        status: err.status,
        method: err.method,
        url: err.url,
        body: err.responseBody,
      };
    }
  } else if (err?.code === 'NOT_CONNECTED') {
    status = 409;
    body = {
      code: 'not_connected',
      message: 'No FitnessSyncer account is connected',
    };
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    body = { code: 'invalid_json', message: 'Request body is not valid JSON' };
  }

  const log = req.log ?? console;
  const logPayload = { err, status, path: req.originalUrl, method: req.method };
  if (status >= 500) log.error(logPayload, 'request failed');
  else log.warn(logPayload, 'request rejected');

  if (status >= 500 && !config.isProduction && err?.stack) {
    body.stack = err.stack.split('\n');
  }

  res.status(status).json({ error: body });
}
