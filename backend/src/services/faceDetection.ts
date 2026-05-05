import {
  RekognitionClient,
  DetectFacesCommand,
  type FaceDetail,
} from '@aws-sdk/client-rekognition';
import sharp from 'sharp';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

/**
 * Face Detection Service using AWS Rekognition
 *
 * Production-grade face detection using AWS Rekognition DetectFaces API.
 * 
 * AWS Rekognition limits:
 * - Maximum image size: 5 MB (5242880 bytes)
 * - We resize images > 5 MB before sending to Rekognition
 * 
 * Rules:
 * - Reject if 2+ faces detected  → "Multiple faces detected"
 * - Reject if face area < 10% of image area → "Face is too small"
 * - If 0 faces: pass through (no strict face requirement)
 */

export interface FaceDetectionResult {
  faceCount: number;
  isMultipleFaces: boolean;
  isFaceTooSmall: boolean;
  rejectionReason?: string;
}

export class FaceDetectionService {
  private readonly client: RekognitionClient;

  // Minimum face bounding box area as % of total image (10%)
  private readonly MIN_FACE_AREA_PERCENT = 10;
  
  // AWS Rekognition max image size: 5 MB
  private readonly MAX_REKOGNITION_SIZE = 5 * 1024 * 1024;

  constructor() {
    // Use us-east-1 region for Rekognition (better availability)
    this.client = new RekognitionClient({
      region: 'us-east-1',
      credentials: {
        accessKeyId: env.AWS_ACCESS_KEY_ID,
        secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
      },
    });
  }

  /**
   * Detect faces in image buffer using AWS Rekognition.
   * Returns face count and rejection reason if applicable.
   */
  async detectFaces(buffer: Buffer): Promise<FaceDetectionResult> {
    try {
      // Resize image if it exceeds Rekognition's 5 MB limit
      let processedBuffer = buffer;
      if (buffer.length > this.MAX_REKOGNITION_SIZE) {
        logger.info(`Image size ${buffer.length} bytes exceeds 5 MB, resizing for Rekognition`);
        processedBuffer = await sharp(buffer)
          .resize(1920, 1920, { fit: 'inside', withoutEnlargement: true })
          .jpeg({ quality: 85 })
          .toBuffer();
        logger.info(`Resized to ${processedBuffer.length} bytes`);
      }

      const command = new DetectFacesCommand({
        Image: { Bytes: processedBuffer },
        Attributes: ['DEFAULT'], // BoundingBox is included in DEFAULT
      });

      const response = await this.client.send(command);
      const faces: FaceDetail[] = response.FaceDetails ?? [];
      const faceCount = faces.length;

      logger.info(`AWS Rekognition: found ${faceCount} face(s)`);

      // Rule 1: Multiple faces
      if (faceCount >= 2) {
        return {
          faceCount,
          isMultipleFaces: true,
          isFaceTooSmall: false,
          rejectionReason: 'Multiple faces detected',
        };
      }

      // Rule 2: Face too small (only check if exactly 1 face found)
      if (faceCount === 1) {
        const face = faces[0];
        const box = face.BoundingBox;

        if (box && box.Width != null && box.Height != null) {
          // BoundingBox values are fractions of image dimensions (0.0 – 1.0)
          // So area = Width * Height gives fraction of total image area
          const faceAreaPercent = box.Width * box.Height * 100;

          logger.debug(
            `Face area: ${faceAreaPercent.toFixed(1)}% (min: ${this.MIN_FACE_AREA_PERCENT}%)`
          );

          if (faceAreaPercent < this.MIN_FACE_AREA_PERCENT) {
            return {
              faceCount,
              isMultipleFaces: false,
              isFaceTooSmall: true,
              rejectionReason: 'Face is too small',
            };
          }
        }
      }

      // 0 faces or 1 valid face — pass
      return {
        faceCount,
        isMultipleFaces: false,
        isFaceTooSmall: false,
      };
    } catch (error) {
      // If Rekognition fails (e.g. permissions, network), log and skip the check
      // rather than rejecting valid images due to infrastructure issues
      logger.error('AWS Rekognition failed, skipping face detection', error as Error);
      return {
        faceCount: 0,
        isMultipleFaces: false,
        isFaceTooSmall: false,
      };
    }
  }
}

export const faceDetectionService = new FaceDetectionService();
