import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { config } from './config/index.js';
import { openapiDocument } from './docs/openapi.js';
import { logger } from './lib/logger.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFound } from './middleware/notFound.js';
import { apiRouter } from './routes.js';

/**
 * Builds the Express app with no side effects (no listen, no timers) so it can
 * be imported directly in tests.
 */
export function createApp() {
  const app = express();

  // Behind a reverse proxy in production: trust X-Forwarded-* for correct
  // client IPs (rate limiting) and protocol.
  app.set('trust proxy', config.isProduction ? 1 : false);
  app.disable('x-powered-by');

  // API docs. Mounted before helmet so Swagger UI's inline assets aren't blocked
  // by the Content-Security-Policy applied to the API itself.
  app.get('/docs.json', (_req, res) => res.json(openapiDocument));
  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openapiDocument));

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins.length ? config.corsOrigins : false,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: {
        ignore: (req) =>
          req.url === '/health' || req.url === '/api/activities/stream',
      },
    }),
  );

  app.use(
    rateLimit({
      windowMs: 60_000,
      limit: 120,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
    }),
  );

  app.use(apiRouter);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
