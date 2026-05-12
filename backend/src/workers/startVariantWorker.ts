import { variantWorker } from './variantWorker.js';
import { logger } from '../utils/logger.js';
import { VARIANT_CONCURRENCY } from '../queue/queueConfig.js';

logger.info(`Starting Variant Worker with concurrency: ${VARIANT_CONCURRENCY}`);

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down Variant Worker...');
  await variantWorker.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
