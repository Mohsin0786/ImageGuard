import PQueue from 'p-queue';
import { validationService } from '../services/validation.js';
import { logger } from '../utils/logger.js';

/**
 * Validation Queue using p-queue
 * Concurrency: 3 (process up to 3 validations simultaneously)
 */

const queue = new PQueue({
  concurrency: 3,
  autoStart: true,
});

/**
 * Enqueue async validation job
 * Non-blocking - returns immediately
 * @param imageId - Database image ID
 * @param buffer - Image buffer
 * @param tempKey - Optional S3 temp key (for presigned URL approach)
 */
export async function enqueueValidation(imageId: string, buffer: Buffer, tempKey?: string): Promise<void> {
  queue.add(async () => {
    logger.info(`Processing validation job for image: ${imageId}`);
    await validationService.validateAsync(imageId, buffer, tempKey);
  }).catch((error) => {
    logger.error(`Validation queue error for image: ${imageId}`, error);
  });

  logger.info(`Validation job enqueued for image: ${imageId} (queue size: ${queue.size})`);
}

/**
 * Get queue stats (for monitoring)
 */
export function getQueueStats() {
  return {
    size: queue.size,
    pending: queue.pending,
  };
}
