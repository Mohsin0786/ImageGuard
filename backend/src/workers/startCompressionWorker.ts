import { compressionWorker } from './compressionWorker.js';
import { logger } from '../utils/logger.js';
import { COMPRESSION_CONCURRENCY } from '../queue/queueConfig.js';

logger.info(`Starting Compression Worker with concurrency: ${COMPRESSION_CONCURRENCY}`);

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down Compression Worker...');
  await compressionWorker.close();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
