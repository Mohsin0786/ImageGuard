import { conversionWorker } from './conversionWorker.js';
import { logger } from '../utils/logger.js';
import { CONVERSION_CONCURRENCY } from '../queue/queueConfig.js';

logger.info(`Starting Conversion Worker with concurrency: ${CONVERSION_CONCURRENCY}`);

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down Conversion Worker...');
  await conversionWorker.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
