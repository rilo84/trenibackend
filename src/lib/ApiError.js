/**
 * Error type for anything we want to translate into a specific HTTP response.
 * Anything else that reaches the error handler becomes a 500.
 */
export class ApiError extends Error {
  constructor(status, message, { code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code ?? httpCodeSlug(status);
    this.details = details;
  }

  static badRequest(message, opts) {
    return new ApiError(400, message, opts);
  }

  static unauthorized(message = 'Unauthorized', opts) {
    return new ApiError(401, message, opts);
  }

  static notFound(message = 'Not found', opts) {
    return new ApiError(404, message, opts);
  }

  static conflict(message, opts) {
    return new ApiError(409, message, opts);
  }

  static badGateway(message = 'Upstream request failed', opts) {
    return new ApiError(502, message, opts);
  }
}

function httpCodeSlug(status) {
  return (
    {
      400: 'bad_request',
      401: 'unauthorized',
      403: 'forbidden',
      404: 'not_found',
      409: 'conflict',
      429: 'rate_limited',
      500: 'internal_error',
      502: 'bad_gateway',
      503: 'service_unavailable',
    }[status] ?? 'error'
  );
}
