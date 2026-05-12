import { Worker, Job } from 'bullmq';
import sharp from 'sharp';
import { prisma } from '../db/prisma.js';
import { storageService } from '../services/storage.js';
import { compressionQueue, createRedisConnection, CONVERSION_CONCURRENCY } from '../queue/queueConfig.js';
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

interface ConversionJobData {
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

async function processConversion(job: Job<ConversionJobData>): Promise<void> {
  const { jobId, imageId } = job.data;

  try {
    // Update status to PROCESSING
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        status: 'PROCESSING',
        currentStage: 'conversion',
      },
    });

    const convertedKey = `pipeline/${jobId}/converted.jpg`;

    // Check if already converted (idempotency)
    const exists = await checkS3FileExists(convertedKey);
    if (exists) {
      logger.info(`Conversion already exists for job ${jobId}, skipping`);
      await compressionQueue.add('compress-image', { jobId, imageId });
      return;
    }

    // Get original image from database
    const image = await prisma.image.findUnique({
      where: { id: imageId },
    });

    if (!image || !image.s3Key) {
      throw new Error(`Image ${imageId} not found or has no S3 key`);
    }

    // Download original image
    const imageBuffer = await storageService.downloadImage(image.s3Key);

    // Convert to JPEG using sharp
    const convertedBuffer = await sharp(imageBuffer)
      .jpeg({ quality: 100 }) // High quality for conversion stage
      .toBuffer();

    // Upload converted image
    await storageService.uploadImage(convertedKey, convertedBuffer, 'image/jpeg');

    logger.info(`Converted image for job ${jobId}`);

    // Enqueue to compression queue
    await compressionQueue.add('compress-image', { jobId, imageId });
  } catch (error: any) {
    logger.error(`Conversion failed for job ${jobId}:`, error);

    // Update job status to FAILED
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        status: 'FAILED',
        errorReason: error.message || 'Conversion failed',
        currentStage: 'conversion',
      },
    });

    throw error;
  }
}

export const conversionWorker = new Worker<ConversionJobData>(
  'conversion-queue',
  processConversion,
  {
    connection: createRedisConnection(),
    concurrency: CONVERSION_CONCURRENCY,
  }
);

conversionWorker.on('completed', (job) => {
  logger.info(`Conversion job ${job.id} completed`);
});

conversionWorker.on('failed', (job, err) => {
  logger.error(`Conversion job ${job?.id} failed:`, err);
});
