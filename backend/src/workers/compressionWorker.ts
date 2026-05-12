import { Worker, Job } from 'bullmq';
import sharp from 'sharp';
import { prisma } from '../db/prisma.js';
import { storageService } from '../services/storage.js';
import { variantQueue, createRedisConnection, COMPRESSION_CONCURRENCY } from '../queue/queueConfig.js';
import { logger } from '../utils/logger.js';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';

const s3Client = new S3Client({
  region: env.AWS_REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
});

interface CompressionJobData {
  jobId: string;
  imageId: string;
}

async function checkS3FileExists(key: string): Promise<boolean> {
  try {
    const command = new HeadObjectCommand({
      Bucket: env.S3_BUCKET_NAME,
      Key: key,
    });
    await s3Client.send(command);
    return true;
  } catch (error: any) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
      return false;
    }
    throw error;
  }
}

async function processCompression(job: Job<CompressionJobData>): Promise<void> {
  const { jobId, imageId } = job.data;

  try {
    // Update current stage to compression
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        currentStage: 'compression',
      },
    });

    const convertedKey = `pipeline/${jobId}/converted.jpg`;
    const compressedKey = `pipeline/${jobId}/compressed.jpg`;

    // Check if already compressed (idempotency)
    const exists = await checkS3FileExists(compressedKey);
    if (exists) {
      logger.info(`Compression already exists for job ${jobId}, skipping`);
      await variantQueue.add('generate-variants', { jobId, imageId });
      return;
    }

    // Download converted image
    const convertedBuffer = await storageService.downloadImage(convertedKey);
    const inputSizeBytes = convertedBuffer.length;

    // Compress using sharp with quality 80 and mozjpeg
    const compressedBuffer = await sharp(convertedBuffer)
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer();

    const outputSizeBytes = compressedBuffer.length;
    const compressionRatio = outputSizeBytes / inputSizeBytes;

    // Upload compressed image
    await storageService.uploadImage(compressedKey, compressedBuffer, 'image/jpeg');

    // Update job with compression metrics
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        inputSizeBytes,
        outputSizeBytes,
        compressionRatio,
      },
    });

    logger.info(`Compressed image for job ${jobId} (ratio: ${compressionRatio.toFixed(2)})`);

    // Enqueue to variant queue
    await variantQueue.add('generate-variants', { jobId, imageId });
  } catch (error: any) {
    logger.error(`Compression failed for job ${jobId}:`, error);

    // Update job status to FAILED
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        status: 'FAILED',
        errorReason: error.message || 'Compression failed',
        currentStage: 'compression',
      },
    });

    throw error;
  }
}

export const compressionWorker = new Worker<CompressionJobData>(
  'compression-queue',
  processCompression,
  {
    connection: createRedisConnection(),
    concurrency: COMPRESSION_CONCURRENCY,
  }
);

compressionWorker.on('completed', (job) => {
  logger.info(`Compression job ${job.id} completed`);
});

compressionWorker.on('failed', (job, err) => {
  logger.error(`Compression job ${job?.id} failed:`, err);
});
