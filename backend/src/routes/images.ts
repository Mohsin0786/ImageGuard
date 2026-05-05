import express from 'express';
import { uploadRateLimiter } from '../middleware/security.js';
import { imageController } from '../controllers/imageController.js';
import { asyncHandler } from '../utils/errors.js';

const router = express.Router();

/**
 * Image Routes - HTTP routing only
 * 
 * Responsibilities:
 * - Define HTTP routes
 * - Apply middleware (rate limiting, authentication, etc.)
 * - Delegate to controller
 */

/**
 * POST /api/images/upload-url
 * Request presigned URL for direct S3 upload
 */
router.post(
  '/upload-url',
  uploadRateLimiter,
  asyncHandler(imageController.requestUploadUrl.bind(imageController))
);

/**
 * POST /api/images/complete-upload
 * Notify backend that upload is complete, start validation
 */
router.post(
  '/complete-upload',
  asyncHandler(imageController.completeUpload.bind(imageController))
);

/**
 * GET /api/images/:id/status
 * Get current status of image (for polling)
 */
router.get(
  '/:id/status',
  asyncHandler(imageController.getImageStatus.bind(imageController))
);

/**
 * GET /api/images/:id
 * Get full image record with signed URL
 */
router.get(
  '/:id',
  asyncHandler(imageController.getImageDetails.bind(imageController))
);

/**
 * GET /api/images
 * Get paginated list of images
 */
router.get(
  '/',
  asyncHandler(imageController.getImages.bind(imageController))
);

/**
 * DELETE /api/images/:id
 * Soft-delete image and remove from S3
 */
router.delete(
  '/:id',
  asyncHandler(imageController.deleteImage.bind(imageController))
);

export default router;
