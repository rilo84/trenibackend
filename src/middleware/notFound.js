import { ApiError } from '../lib/ApiError.js';

/** Any unmatched route becomes a structured 404 via the error handler. */
export function notFound(req, _res, next) {
  next(ApiError.notFound(`Cannot ${req.method} ${req.originalUrl}`));
}
