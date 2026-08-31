import { config } from '../config/index.js';
import { logger } from './logger.js';

/**
 * Error thrown when an outbound HTTP call ultimately fails (after retries) or
 * returns a non-2xx status that the caller asked us to treat as an error.
 */
export class HttpError extends Error {
  constructor(message, { status, url, method, body, cause } = {}) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
    this.method = method;
    this.responseBody = body;
    if (cause) this.cause = cause;
  }

  /** Distinguish "their fault, don't hammer them" from "our request was bad". */
  get isRetryable() {
    if (this.status === undefined) return true; // network error / timeout
    if (this.status === 429) return true;
    return this.status >= 500;
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Full jitter exponential backoff (AWS "Exponential Backoff and Jitter").
 * attempt is 0-based: 0 -> up to base, 1 -> up to 2*base, 2 -> up to 4*base ...
 */
function backoffDelay(attempt, baseMs) {
  const ceiling = baseMs * 2 ** attempt;
  return Math.random() * ceiling;
}

/**
 * Respect an upstream Retry-After header (seconds, or an HTTP date).
 */
function retryAfterMs(response) {
  const header = response?.headers?.get?.('retry-after');
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return seconds * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

/**
 * fetch() wrapper for talking to third-party APIs.
 *
 *  - per-attempt timeout via AbortController
 *  - retries on network errors and retryable status codes
 *  - exponential backoff with full jitter, honouring Retry-After
 *  - structured logging of every attempt
 *
 * @param {string} url
 * @param {RequestInit & {
 *   timeoutMs?: number,
 *   maxRetries?: number,
 *   retryBaseDelayMs?: number,
 *   parse?: 'json' | 'text' | 'none',
 *   expectOk?: boolean,
 * }} [options]
 */
export async function request(url, options = {}) {
  const {
    timeoutMs = config.http.timeoutMs,
    maxRetries = config.http.maxRetries,
    retryBaseDelayMs = config.http.retryBaseDelayMs,
    parse = 'json',
    expectOk = true,
    ...fetchOptions
  } = options;

  const method = (fetchOptions.method ?? 'GET').toUpperCase();
  let lastError;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = performance.now();

    try {
      const response = await fetch(url, {
        ...fetchOptions,
        signal: controller.signal,
      });
      const durationMs = Math.round(performance.now() - startedAt);

      logger.debug(
        { method, url, status: response.status, attempt, durationMs },
        'outbound request',
      );

      if (expectOk && !response.ok) {
        const retryable = RETRYABLE_STATUS.has(response.status);
        if (retryable && attempt < maxRetries) {
          const wait =
            retryAfterMs(response) ?? backoffDelay(attempt, retryBaseDelayMs);
          logger.warn(
            { method, url, status: response.status, attempt, wait },
            'retrying after non-2xx response',
          );
          await sleep(wait);
          continue;
        }
        const body = await safeBody(response);
        logger.warn(
          { method, url, status: response.status, body },
          'non-retryable error response from upstream',
        );
        throw new HttpError(`${method} ${url} -> ${response.status}`, {
          status: response.status,
          url,
          method,
          body,
        });
      }

      return await parseBody(response, parse);
    } catch (error) {
      lastError = error;

      // A deliberate HttpError for a non-retryable status: surface immediately.
      if (error instanceof HttpError && error.status !== undefined) {
        throw error;
      }

      const isAbort = error.name === 'AbortError';
      const label = isAbort ? 'timeout' : 'network error';

      if (attempt < maxRetries) {
        const wait = backoffDelay(attempt, retryBaseDelayMs);
        logger.warn(
          { method, url, attempt, wait, err: error.message },
          `retrying after ${label}`,
        );
        await sleep(wait);
        continue;
      }

      throw new HttpError(`${method} ${url} failed: ${label}`, {
        url,
        method,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError;
}

async function parseBody(response, parse) {
  if (parse === 'none' || response.status === 204) return null;
  if (parse === 'text') return response.text();
  return response.json();
}

async function safeBody(response) {
  try {
    const text = await response.text();
    try {
      return JSON.parse(text);
    } catch {
      return text.slice(0, 2000);
    }
  } catch {
    return null;
  }
}
