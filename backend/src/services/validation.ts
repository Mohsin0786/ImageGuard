import sharp from 'sharp';
import { prisma } from '../db/prisma.js';
import { storageService } from './storage.js';
import { blurDetectionService } from './blurDetection.js';
import { faceDetectionService } from './faceDetection.js';
import { hashService } from './hashService.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';
import fs from 'fs/promises';
import { enqueuePipelineJob } from './pipelineService.js';

/**
 * Validation Service - orchestrates the validation pipeline
 * 
 * SYNC checks (before 202 response):
 * 1. Magic bytes validation
 * 2. Resolution check (min 200x200)
 * 3. HEIC → JPEG conversion
 * 
 * ASYNC checks (background queue):
 * 4. Blur detection
 * 5. Face detection (SKIPPED for 2-hour assessment)
 * 6. Duplicate detection
 */

interface ValidationResult {
  isValid: boolean;
  buffer: Buffer;
  metadata: {
    width: number;
    height: number;
    format: string;
  };
  rejectionReason?: string;
}

export class ValidationService {
  /**
   * Synchronous validation from buffer (for presigned URL approach)
   */
  async validateSyncFromBuffer(buffer: Buffer): Promise<ValidationResult> {
    try {
      // 1. Magic bytes validation (verify true MIME type)
      const detectedFormat = await this.detectFormat(buffer);
      if (!['jpeg', 'png', 'heic'].includes(detectedFormat)) {
        return {
          isValid: false,
          buffer,
          metadata: { width: 0, height: 0, format: detectedFormat },
          rejectionReason: 'Invalid format',
        };
      }

      // 2. HEIC → JPEG conversion (if needed)
      if (detectedFormat === 'heic') {
        logger.info('Converting HEIC to JPEG');
        buffer = Buffer.from(await sharp(buffer).toFormat('jpeg').toBuffer());
      }

      // 3. Get metadata and check resolution
      const metadata = await sharp(buffer).metadata();
      
      if (!metadata.width || !metadata.height) {
        return {
          isValid: false,
          buffer,
          metadata: { width: 0, height: 0, format: detectedFormat },
          rejectionReason: 'Invalid format',
        };
      }

      if (metadata.width < 200 || metadata.height < 200) {
        return {
          isValid: false,
          buffer,
          metadata: {
            width: metadata.width,
            height: metadata.height,
            format: detectedFormat,
          },
          rejectionReason: 'Image resolution too small',
        };
      }

      // All sync checks passed
      return {
        isValid: true,
        buffer,
        metadata: {
          width: metadata.width,
          height: metadata.height,
          format: detectedFormat,
        },
      };
    } catch (error) {
      logger.error('Sync validation failed', error as Error);
      throw new AppError(422, 'Invalid image file');
    }
  }

  /**
   * Synchronous validation (runs before 202 response)
   */
  async validateSync(filePath: string, _originalFormat?: string): Promise<ValidationResult> {
    try {
      // Read file buffer
      let buffer: Buffer = await fs.readFile(filePath) as Buffer;

      // 1. Magic bytes validation (verify true MIME type)
      const detectedFormat = await this.detectFormat(buffer);
      if (!['jpeg', 'png', 'heic'].includes(detectedFormat)) {
        return {
          isValid: false,
          buffer,
          metadata: { width: 0, height: 0, format: detectedFormat },
          rejectionReason: 'Invalid format',
        };
      }

      // 2. HEIC → JPEG conversion (if needed)
      if (detectedFormat === 'heic') {
        logger.info('Converting HEIC to JPEG');
        buffer = Buffer.from(await sharp(buffer).toFormat('jpeg').toBuffer());
      }

      // 3. Get metadata and check resolution
      const metadata = await sharp(buffer).metadata();
      
      if (!metadata.width || !metadata.height) {
        return {
          isValid: false,
          buffer,
          metadata: { width: 0, height: 0, format: detectedFormat },
          rejectionReason: 'Invalid format',
        };
      }

      if (metadata.width < 200 || metadata.height < 200) {
        return {
          isValid: false,
          buffer,
          metadata: {
            width: metadata.width,
            height: metadata.height,
            format: detectedFormat,
          },
          rejectionReason: 'Image resolution too small',
        };
      }

      // All sync checks passed
      return {
        isValid: true,
        buffer,
        metadata: {
          width: metadata.width,
          height: metadata.height,
          format: detectedFormat,
        },
      };
    } catch (error) {
      logger.error('Sync validation failed', error as Error);
      throw new AppError(422, 'Invalid image file');
    }
  }

  /**
   * Asynchronous validation (runs in background queue)
   * Fail-fast: stops at first rejection
   * @param imageId - Database image ID
   * @param buffer - Image buffer
   * @param tempKey - Optional S3 temp key (for presigned URL approach)
   */
  async validateAsync(imageId: string, buffer: Buffer, tempKey?: string): Promise<void> {
  try {
    logger.info(`Starting async validation for image: ${imageId}`);

    // Run cheap operations in parallel
    const [blurResult, pHash] = await Promise.all([
      blurDetectionService.detectBlur(buffer),
      hashService.computeHash(buffer),
    ]);

    if (blurResult.isBlurry) {
      await this.rejectImage(imageId, 'Image is too blurry', buffer, tempKey);
      return;
    }

    // Check duplicate BEFORE expensive AWS call
    const isDuplicate = await this.checkDuplicate(pHash);
    if (isDuplicate) {
      await this.rejectImage(imageId, 'Duplicate image', buffer, tempKey);
      return;
    }

    // Now call AWS Rekognition ONLY if needed
    const faceResult = await faceDetectionService.detectFaces(buffer);
    if (faceResult.rejectionReason) {
      await this.rejectImage(imageId, faceResult.rejectionReason, buffer, tempKey);
      return;
    }

    // Accept image
    await this.acceptImage(imageId, buffer, pHash, tempKey);

  } catch (error) {
    logger.error(`Async validation failed for image: ${imageId}`, error as Error);
    await this.rejectImage(imageId, 'Validation error', buffer, tempKey);
  }
}

  /**
   * Detect image format from magic bytes
   */
  private async detectFormat(buffer: Buffer): Promise<string> {
    const metadata = await sharp(buffer).metadata();
    return metadata.format || 'unknown';
  }

  /**
   * Check if image is duplicate by comparing pHash
   * Only checks against non-deleted accepted images
   */
  private async checkDuplicate(pHash: string): Promise<boolean> {
    // Query all accepted images with pHash (excluding deleted ones)
    const acceptedImages = await prisma.image.findMany({
      where: {
        status: 'ACCEPTED',
        pHash: { not: null },
        deletedAt: null, // ✅ Exclude soft-deleted images
      },
      select: { pHash: true },
    });

    // Compare Hamming distance with each
    for (const image of acceptedImages) {
      if (image.pHash && hashService.isDuplicate(pHash, image.pHash)) {
        logger.info('Duplicate image detected');
        return true;
      }
    }

    return false;
  }

  /**
   * Accept image: move from temp to images/ folder or upload to S3
   * @param tempKey - Optional S3 temp key (for presigned URL approach)
   */
  private async acceptImage(imageId: string, buffer: Buffer, pHash: string, tempKey?: string): Promise<void> {
    const s3Key = `images/${imageId}.jpg`;
    
    if (tempKey) {
      // Presigned URL approach: move from temp to images/
      await storageService.moveImage(tempKey, s3Key);
    } else {
      // Legacy Multer approach: upload buffer to S3
      await storageService.uploadImage(s3Key, buffer, 'image/jpeg');
    }

    // Get final metadata
    const metadata = await sharp(buffer).metadata();

    // Update database
    await prisma.image.update({
      where: { id: imageId },
      data: {
        status: 'ACCEPTED',
        s3Key,
        pHash,
        width: metadata.width,
        height: metadata.height,
      },
    });

    logger.info(`Image accepted: ${imageId}`);

    // Enqueue to pipeline
    try {
      await enqueuePipelineJob(imageId);
    } catch (error) {
      logger.error(`Failed to enqueue pipeline job for image ${imageId}:`, error as Error);
      // Don't fail validation if pipeline enqueue fails
    }
  }

  /**
   * Reject image: move from temp to rejected/ folder or upload to S3
   * @param tempKey - Optional S3 temp key (for presigned URL approach)
   */
  private async rejectImage(imageId: string, rejectionReason: string, buffer?: Buffer, tempKey?: string): Promise<void> {
    const s3Key = `rejected/${imageId}.jpg`;
    
    if (tempKey && buffer) {
      // Presigned URL approach: move from temp to rejected/
      try {
        await storageService.moveImage(tempKey, s3Key);
        
        // Update database with rejection and S3 key
        await prisma.image.update({
          where: { id: imageId },
          data: {
            status: 'REJECTED',
            rejectionReason,
            s3Key,
          },
        });
      } catch (error) {
        logger.error(`Failed to move rejected image: ${imageId}`, error as Error);
        // Still update database even if move fails
        await prisma.image.update({
          where: { id: imageId },
          data: {
            status: 'REJECTED',
            rejectionReason,
          },
        });
      }
    } else if (buffer) {
      // Legacy Multer approach: upload buffer to S3
      try {
        await storageService.uploadImage(s3Key, buffer, 'image/jpeg');
        
        // Update database with rejection and S3 key
        await prisma.image.update({
          where: { id: imageId },
          data: {
            status: 'REJECTED',
            rejectionReason,
            s3Key,
          },
        });
      } catch (error) {
        logger.error(`Failed to upload rejected image to S3: ${imageId}`, error as Error);
        // Still update database even if S3 upload fails
        await prisma.image.update({
          where: { id: imageId },
          data: {
            status: 'REJECTED',
            rejectionReason,
          },
        });
      }
    } else {
      // No buffer provided (sync validation failure)
      await prisma.image.update({
        where: { id: imageId },
        data: {
          status: 'REJECTED',
          rejectionReason,
        },
      });
    }

    logger.info(`Image rejected: ${imageId} - ${rejectionReason}`);
  }
}

export const validationService = new ValidationService();
