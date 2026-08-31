import { createApp } from './app.js';
import { config } from './config/index.js';
import { logger } from './lib/logger.js';
import { startSyncJob, stopSyncJob } from './jobs/syncJob.js';

const app = createApp();

const server = app.listen(config.port, () => {
  logger.info(
    { port: config.port, env: config.env },
    'Treni backend listening',
  );
  startSyncJob();
});

// Give in-flight requests a chance to finish before the process exits.
function shutdown(signal) {
  logger.info({ signal }, 'shutting down');
  stopSyncJob();
  server.close((err) => {
    if (err) {
      logger.error({ err }, 'error during shutdown');
      process.exit(1);
    }
    process.exit(0);
  });
  // Hard limit so a stuck connection can't block forever.
  setTimeout(() => process.exit(1), 10_000).unref();
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => shutdown(signal));
}

process.on('unhandledRejection', (reason) => {
  logger.error({ err: reason }, 'unhandled promise rejection');
});
