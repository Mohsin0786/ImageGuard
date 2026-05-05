import { prisma } from '../db/prisma.js';
import { storageService } from './storage.js';
import { validationService } from './validation.js';
import { enqueueValidation } from '../queue/validationQueue.js';
import { logger } from '../utils/logger.js';
import { AppError } from '../utils/errors.js';

/**
 * Image Service - Core business logic for image operations
 * 
 * Responsibilities:
 * - Orchestrate image upload workflow
 * - Manage image lifecycle (create, read, update, delete)
 * - Coordinate with storage and validation services
 */

export interface UploadUrlRequest {
  filename: string;
  contentType: string;
  fileSizeBytes: number;
}

export interface UploadUrlResponse {
  imageId: string;
  uploadUrl: string;
  expiresIn: number;
}

export interface CompleteUploadRequest {
  imageId: string;
}

export interface ImageStatusResponse {
  id: string;
  status: 'pending' | 'accepted' | 'rejected';
  rejectionReason?: string;
}

export interface ImageDetailsResponse {
  id: string;
  filename: string;
  originalFormat: string;
  status: string;
  rejectionReason?: string;
  width?: number;
  height?: number;
  fileSizeBytes: number;
  createdAt: Date;
  updatedAt: Date;
  signedUrl?: string;
}

export interface ImageListResponse {
  data: Array<{
    id: string;
    filename: string;
    status: string;
    rejectionReason?: string;
    width?: number;
    height?: number;
    createdAt: Date;
    updatedAt: Date;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export class ImageService {
  /**
   * Request presigned URL for direct S3 upload
   */
  async requestUploadUrl(request: UploadUrlRequest): Promise<UploadUrlResponse> {
    const { filename, contentType, fileSizeBytes } = request;

    // Create database record
    const image = await prisma.image.create({
      data: {
        filename,
        originalFormat: contentType.split('/')[1],
        fileSizeBytes,
        status: 'PENDING',
      },
    });

    // Generate presigned URL for temp upload
    const presignedUrl = await storageService.getPresignedUploadUrl(
      `${image.id}.jpg`,
      contentType,
      fileSizeBytes
    );

    logger.info(`Generated presigned URL for image: ${image.id}`);

    return {
      imageId: image.id,
      uploadUrl: presignedUrl,
      expiresIn: 300, // 5 minutes
    };
  }

  /**
   * Complete upload and start validation
   */
  async completeUpload(request: CompleteUploadRequest): Promise<ImageStatusResponse> {
    const { imageId } = request;

    // Verify image exists
    const image = await prisma.image.findUnique({
      where: { id: imageId },
    });

    if (!image) {
      throw new AppError(404, 'Image not found');
    }

    if (image.status !== 'PENDING') {
      throw new AppError(400, 'Image already processed');
    }

    // Download from S3 temp location
    const tempKey = `temp/${imageId}.jpg`;
    const buffer = await storageService.downloadImage(tempKey);

    // Run sync validation
    const syncResult = await validationService.validateSyncFromBuffer(buffer);

    if (!syncResult.isValid) {
      // Sync validation failed - move to rejected and update DB
      await storageService.moveImage(tempKey, `rejected/${imageId}.jpg`);
      await prisma.image.update({
        where: { id: imageId },
        data: {
          status: 'REJECTED',
          rejectionReason: syncResult.rejectionReason,
          s3Key: `rejected/${imageId}.jpg`,
          width: syncResult.metadata.width,
          height: syncResult.metadata.height,
        },
      });

      return {
        id: imageId,
        status: 'rejected',
        rejectionReason: syncResult.rejectionReason,
      };
    }

    // Update metadata from sync validation
    await prisma.image.update({
      where: { id: imageId },
      data: {
        width: syncResult.metadata.width,
        height: syncResult.metadata.height,
      },
    });

    // Sync validation passed - queue async validation
    await enqueueValidation(imageId, buffer, tempKey);

    logger.info(`Image queued for async validation: ${imageId}`);

    return {
      id: imageId,
      status: 'pending',
    };
  }

  /**
   * Get image status (for polling)
   */
  async getImageStatus(imageId: string): Promise<ImageStatusResponse> {
    const image = await prisma.image.findUnique({
      where: { id: imageId },
      select: {
        id: true,
        status: true,
        rejectionReason: true,
      },
    });

    if (!image) {
      throw new AppError(404, 'Image not found');
    }

    return {
      id: image.id,
      status: image.status.toLowerCase() as 'pending' | 'accepted' | 'rejected',
      rejectionReason: image.rejectionReason || undefined,
    };
  }

  /**
   * Get full image details with signed URL
   */
  async getImageDetails(imageId: string): Promise<ImageDetailsResponse> {
    const image = await prisma.image.findUnique({
      where: { id: imageId },
    });

    if (!image || image.deletedAt) {
      throw new AppError(404, 'Image not found');
    }

    // Generate signed URL for images with S3 key
    let signedUrl: string | undefined;
    if (image.s3Key) {
      signedUrl = await storageService.getSignedUrl(image.s3Key);
    }

    return {
      id: image.id,
      filename: image.filename,
      originalFormat: image.originalFormat,
      status: image.status.toLowerCase(),
      rejectionReason: image.rejectionReason || undefined,
      width: image.width || undefined,
      height: image.height || undefined,
      fileSizeBytes: image.fileSizeBytes,
      createdAt: image.createdAt,
      updatedAt: image.updatedAt,
      signedUrl,
    };
  }

  /**
   * Get paginated list of images
   */
  async getImages(
    status?: string,
    page: number = 1,
    limit: number = 20
  ): Promise<ImageListResponse> {
    const skip = (page - 1) * limit;
    const maxLimit = Math.min(limit, 100);

    // Build where clause
    const where: any = {
      deletedAt: null,
    };
    if (status) {
      where.status = status.toUpperCase();
    }

    // Query images and total count
    const [images, total] = await Promise.all([
      prisma.image.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: maxLimit,
        select: {
          id: true,
          filename: true,
          status: true,
          rejectionReason: true,
          width: true,
          height: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      prisma.image.count({ where }),
    ]);

    return {
      data: images.map(img => ({
        ...img,
        status: img.status.toLowerCase(),
        rejectionReason: img.rejectionReason || undefined,
        width: img.width || undefined,
        height: img.height || undefined,
      })),
      pagination: {
        page,
        limit: maxLimit,
        total,
        totalPages: Math.ceil(total / maxLimit),
      },
    };
  }

  /**
   * Delete image (soft delete)
   */
  async deleteImage(imageId: string): Promise<void> {
    const image = await prisma.image.findUnique({
      where: { id: imageId },
    });

    if (!image || image.deletedAt) {
      throw new AppError(404, 'Image not found');
    }

    // Delete from S3 if exists
    if (image.s3Key) {
      await storageService.deleteImage(image.s3Key);
    }

    // Soft delete in database
    await prisma.image.update({
      where: { id: imageId },
      data: { deletedAt: new Date() },
    });

    logger.info(`Image deleted: ${imageId}`);
  }
}

export const imageService = new ImageService();
