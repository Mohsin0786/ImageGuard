import { Worker, Job } from 'bullmq';
import sharp from 'sharp';
import { prisma } from '../db/prisma.js';
import { storageService } from '../services/storage.js';
import { createRedisConnection, VARIANT_CONCURRENCY } from '../queue/queueConfig.js';
import { logger } from '../utils/logger.js';

interface VariantJobData {
  jobId: string;
  imageId: string; // Not used in processing but kept for consistency
}

interface VariantConfig {
  type: 'thumbnail' | 'web' | 'full';
  width: number;
  height?: number;
  fit?: 'cover' | 'inside';
}

const VARIANT_CONFIGS: VariantConfig[] = [
  { type: 'thumbnail', width: 150, height: 150, fit: 'cover' },
  { type: 'web', width: 800, fit: 'inside' },
  { type: 'full', width: 1920, fit: 'inside' },
];

async function processVariants(job: Job<VariantJobData>): Promise<void> {
  const { jobId } = job.data;

  try {
    // Update current stage to variant
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        currentStage: 'variant',
      },
    });

    // Check if all variants already exist (idempotency)
    const existingVariants = await prisma.imageVariant.findMany({
      where: { jobId },
    });

    if (existingVariants.length === 3) {
      logger.info(`All variants already exist for job ${jobId}, skipping`);
      await prisma.pipelineJob.update({
        where: { id: jobId },
        data: { status: 'COMPLETE' },
      });
      return;
    }

    const compressedKey = `pipeline/${jobId}/compressed.jpg`;
    const compressedBuffer = await storageService.downloadImage(compressedKey);

    // Generate all variants
    for (const config of VARIANT_CONFIGS) {
      const variantKey = `pipeline/${jobId}/${config.type}.jpg`;

      // Create sharp instance
      let sharpInstance = sharp(compressedBuffer);

      // Apply resize based on config
      if (config.fit === 'cover' && config.height) {
        sharpInstance = sharpInstance.resize(config.width, config.height, {
          fit: 'cover',
          position: 'center',
        });
      } else {
        sharpInstance = sharpInstance.resize(config.width, null, {
          fit: 'inside',
          withoutEnlargement: true,
        });
      }

      // Generate variant
      const variantBuffer = await sharpInstance.jpeg({ quality: 80 }).toBuffer();
      const metadata = await sharp(variantBuffer).metadata();

      // Upload to S3
      await storageService.uploadImage(variantKey, variantBuffer, 'image/jpeg');

      // Create ImageVariant record (upsert for idempotency)
      await prisma.imageVariant.upsert({
        where: {
          jobId_variantType: {
            jobId,
            variantType: config.type,
          },
        },
        create: {
          jobId,
          variantType: config.type,
          s3Key: variantKey,
          width: metadata.width || config.width,
          height: metadata.height || config.height || config.width,
          sizeBytes: variantBuffer.length,
        },
        update: {
          s3Key: variantKey,
          width: metadata.width || config.width,
          height: metadata.height || config.height || config.width,
          sizeBytes: variantBuffer.length,
        },
      });

      logger.info(`Generated ${config.type} variant for job ${jobId}`);
    }

    // Mark job as COMPLETE
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: { status: 'COMPLETE' },
    });

    logger.info(`All variants generated for job ${jobId}`);
  } catch (error: any) {
    logger.error(`Variant generation failed for job ${jobId}:`, error);

    // Update job status to FAILED
    await prisma.pipelineJob.update({
      where: { id: jobId },
      data: {
        status: 'FAILED',
        errorReason: error.message || 'Variant generation failed',
        currentStage: 'variant',
      },
    });

    throw error;
  }
}

export const variantWorker = new Worker<VariantJobData>(
  'variant-queue',
  processVariants,
  {
    connection: createRedisConnection(),
    concurrency: VARIANT_CONCURRENCY,
  }
);

variantWorker.on('completed', (job) => {
  logger.info(`Variant job ${job.id} completed`);
});

variantWorker.on('failed', (job, err) => {
  logger.error(`Variant job ${job?.id} failed:`, err);
});
