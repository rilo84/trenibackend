import pino from 'pino';
import { config } from '../config/index.js';

/**
 * Application logger.
 *
 * Pretty-printed in development, structured JSON in production so it can be
 * shipped to a log aggregator. Never log tokens or full auth headers.
 */
export const logger = pino({
  level: config.logLevel,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'access_token',
      'refresh_token',
      '*.access_token',
      '*.refresh_token',
    ],
    censor: '[redacted]',
  },
  transport: config.isProduction
    ? undefined
    : {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'SYS:HH:MM:ss.l' },
      },
});
