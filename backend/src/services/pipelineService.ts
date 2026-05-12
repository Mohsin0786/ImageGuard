import { prisma } from '../db/prisma.js';
import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { logger } from '../utils/logger.js';

const REDIS_URL = process.env.REDIS_URL;
if (!REDIS_URL) {
  throw new Error('REDIS_URL environment variable is required');
}

// The main API only needs to push jobs to the conversion queue.
// Create a single dedicated connection here rather than importing queueConfig
// (which would spin up connections for all 3 queues unnecessarily).
const redisConnection = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,
  tls: REDIS_URL.startsWith('rediss://') ? {} : undefined,
});

const conversionQueue = new Queue('conversion-queue', {
  connection: redisConnection,
});

export async function enqueuePipelineJob(imageId: string): Promise<void> {
  try {
    const startTime = Date.now();

    // Create PipelineJob record
    const pipelineJob = await prisma.pipelineJob.create({
      data: {
        imageId,
        status: 'PENDING',
      },
    });

    // Enqueue to conversion queue
    await conversionQueue.add('convert-image', {
      jobId: pipelineJob.id,
      imageId,
    });

    const duration = Date.now() - startTime;
    logger.info(`Pipeline job created and enqueued for image ${imageId} in ${duration}ms`);
  } catch (error) {
    logger.error(`Failed to enqueue pipeline job for image ${imageId}:`, error as Error);
    throw error;
  }
}
