import { Request, Response } from 'express';
import { prisma } from '../db/prisma.js';
import { storageService } from '../services/storage.js';
import { logger } from '../utils/logger.js';

interface ImageVariant {
  variantType: string;
  width: number;
  height: number;
  sizeBytes: number;
  s3Key: string;
}

export async function getPipelineStatus(req: Request, res: Response): Promise<void> {
  try {
    const { imageId } = req.params;

    const pipelineJob = await prisma.pipelineJob.findUnique({
      where: { imageId },
      include: {
        variants: true,
      },
    });

    if (!pipelineJob) {
      res.status(404).json({ error: 'Pipeline job not found' });
      return;
    }

    res.json({
      imageId: pipelineJob.imageId,
      status: pipelineJob.status,
      currentStage: pipelineJob.currentStage,
      compressionRatio: pipelineJob.compressionRatio,
      inputSizeBytes: pipelineJob.inputSizeBytes,
      outputSizeBytes: pipelineJob.outputSizeBytes,
      errorReason: pipelineJob.errorReason,
      variants: pipelineJob.variants.map((v: ImageVariant) => ({
        type: v.variantType,
        width: v.width,
        height: v.height,
        sizeBytes: v.sizeBytes,
      })),
    });
  } catch (error) {
    logger.error('Failed to get pipeline status:', error as Error);
    res.status(500).json({ error: 'Internal server error' });
  }
}

export async function getPipelineVariants(req: Request, res: Response): Promise<void> {
  try {
    const { imageId } = req.params;

    const pipelineJob = await prisma.pipelineJob.findUnique({
      where: { imageId },
      include: {
        variants: true,
      },
    });

    if (!pipelineJob) {
      res.status(404).json({ error: 'Pipeline job not found' });
      return;
    }

    // Return empty variants if not complete
    if (pipelineJob.status !== 'COMPLETE') {
      res.json({
        imageId: pipelineJob.imageId,
        status: pipelineJob.status,
        variants: [],
      });
      return;
    }

    // Sort variants in order: thumbnail, web, full
    const variantOrder = ['thumbnail', 'web', 'full'];
    const sortedVariants = pipelineJob.variants.sort(
      (a: ImageVariant, b: ImageVariant) => variantOrder.indexOf(a.variantType) - variantOrder.indexOf(b.variantType)
    );

    // Generate signed URLs for each variant
    const variantsWithUrls = await Promise.all(
      sortedVariants.map(async (variant: ImageVariant) => ({
        type: variant.variantType,
        url: await storageService.getSignedUrl(variant.s3Key, 24 * 3600),
        width: variant.width,
        height: variant.height,
        sizeBytes: variant.sizeBytes,
      }))
    );

    res.json({
      imageId: pipelineJob.imageId,
      status: pipelineJob.status,
      variants: variantsWithUrls,
    });
  } catch (error) {
    logger.error('Failed to get pipeline variants:', error as Error);
    res.status(500).json({ error: 'Internal server error' });
  }
}
