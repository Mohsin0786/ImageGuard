import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { imageService } from '../services/imageService.js';
import { AppError } from '../utils/errors.js';

/**
 * Image Controller - HTTP request/response handling
 * 
 * Responsibilities:
 * - Parse and validate HTTP requests
 * - Call appropriate service methods
 * - Format HTTP responses
 * - Handle errors and return appropriate status codes
 */

// Validation schemas
const uploadRequestSchema = z.object({
  filename: z.string().min(1).max(255),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/heic']),
  fileSizeBytes: z.number().min(1).max(10 * 1024 * 1024), // Max 10MB
});

const completeUploadSchema = z.object({
  imageId: z.string().uuid(),
});

export class ImageController {
  /**
   * POST /api/images/upload-url
   * Request presigned URL for direct S3 upload
   */
  async requestUploadUrl(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Validate request body
      const validatedData = uploadRequestSchema.parse(req.body);

      // Call service
      const result = await imageService.requestUploadUrl(validatedData);

      // Send response
      res.status(200).json(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        const message = error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ');
        return next(new AppError(400, `Invalid request data: ${message}`));
      }
      next(error);
    }
  }

  /**
   * POST /api/images/complete-upload
   * Notify backend that upload is complete, start validation
   */
  async completeUpload(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      // Validate request body
      const validatedData = completeUploadSchema.parse(req.body);

      // Call service
      const result = await imageService.completeUpload(validatedData);

      // Send response (202 Accepted for async processing)
      res.status(202).json(result);
    } catch (error) {
      if (error instanceof z.ZodError) {
        const message = error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ');
        return next(new AppError(400, `Invalid request data: ${message}`));
      }
      next(error);
    }
  }

  /**
   * GET /api/images/:id/status
   * Get current status of image (for polling)
   */
  async getImageStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;

      // Call service
      const result = await imageService.getImageStatus(id);

      // Send response
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/images/:id
   * Get full image record with signed URL
   */
  async getImageDetails(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;

      // Call service
      const result = await imageService.getImageDetails(id);

      // Send response
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/images
   * Get paginated list of images
   */
  async getImages(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const status = req.query.status as string | undefined;
      const page = parseInt(req.query.page as string) || 1;
      const limit = parseInt(req.query.limit as string) || 20;

      // Call service
      const result = await imageService.getImages(status, page, limit);

      // Send response
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/images/:id
   * Soft-delete image and remove from S3
   */
  async deleteImage(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { id } = req.params;

      // Call service
      await imageService.deleteImage(id);

      // Send response (204 No Content)
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  }
}

export const imageController = new ImageController();
