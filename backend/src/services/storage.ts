import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand, CopyObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';

// S3 client configuration
const s3Client = new S3Client({
  region: env.AWS_REGION,
  credentials: {
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
  },
  // Disable automatic checksum — AWS SDK v3 adds x-amz-checksum-crc32 by default
  // which breaks presigned URLs when uploaded from Postman/curl (signature mismatch)
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
});

export class StorageService {
  /**
   * Generate presigned URL for direct upload to S3
   * Uploads go to temp/ folder first, then moved after validation
   */
  async getPresignedUploadUrl(
    key: string,
    contentType: string,
    fileSizeBytes: number
  ): Promise<string> {
    try {
      const command = new PutObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: `temp/${key}`,
        ContentType: contentType,
        ContentLength: fileSizeBytes,
      });

      const signedUrl = await getSignedUrl(s3Client, command, { expiresIn: 300 });
      logger.info(`Generated presigned upload URL for: temp/${key}`);
      return signedUrl;
    } catch (error) {
      logger.error(`Failed to generate presigned upload URL for: ${key}`, error as Error);
      throw error;
    }
  }

  /**
   * Download image from S3
   */
  async downloadImage(key: string): Promise<Buffer> {
    try {
      const command = new GetObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: key,
      });

      const response = await s3Client.send(command);
      const chunks: Uint8Array[] = [];
      
      if (response.Body) {
        // @ts-ignore - Body is a stream
        for await (const chunk of response.Body) {
          chunks.push(chunk);
        }
      }

      const buffer = Buffer.concat(chunks);
      logger.info(`Downloaded image from S3: ${key}`);
      return buffer;
    } catch (error) {
      logger.error(`Failed to download image from S3: ${key}`, error as Error);
      throw error;
    }
  }

  /**
   * Move image from temp to final location (images/ or rejected/)
   */
  async moveImage(sourceKey: string, destinationKey: string): Promise<void> {
    try {
      // Copy to new location
      const copyCommand = new CopyObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        CopySource: `${env.S3_BUCKET_NAME}/${sourceKey}`,
        Key: destinationKey,
      });
      await s3Client.send(copyCommand);

      // Delete from temp
      await this.deleteImage(sourceKey);

      logger.info(`Moved image from ${sourceKey} to ${destinationKey}`);
    } catch (error) {
      logger.error(`Failed to move image from ${sourceKey} to ${destinationKey}`, error as Error);
      throw error;
    }
  }

  /**
   * Upload image buffer to S3 (legacy method for backward compatibility)
   * Key pattern: images/{id}.jpg
   */
  async uploadImage(key: string, buffer: Buffer, contentType: string): Promise<void> {
    try {
      const command = new PutObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: key,
        Body: buffer,
        ContentType: contentType,
      });

      await s3Client.send(command);
      logger.info(`Uploaded image to S3: ${key}`);
    } catch (error) {
      logger.error(`Failed to upload image to S3: ${key}`, error as Error);
      throw error;
    }
  }

  /**
   * Delete image from S3
   */
  async deleteImage(key: string): Promise<void> {
    try {
      const command = new DeleteObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: key,
      });

      await s3Client.send(command);
      logger.info(`Deleted image from S3: ${key}`);
    } catch (error) {
      logger.error(`Failed to delete image from S3: ${key}`, error as Error);
      // Don't throw - soft fail for delete operations
    }
  }

  /**
   * Generate signed URL for image access (24-hour expiry)
   */
  async getSignedUrl(key: string, expiresIn: number = 24*3600): Promise<string> {
    try {
      const command = new GetObjectCommand({
        Bucket: env.S3_BUCKET_NAME,
        Key: key,
      });

      const signedUrl = await getSignedUrl(s3Client, command, { expiresIn });
      return signedUrl;
    } catch (error) {
      logger.error(`Failed to generate signed URL for: ${key}`, error as Error);
      throw error;
    }
  }
}

export const storageService = new StorageService();
