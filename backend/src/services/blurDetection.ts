import sharp from 'sharp';
import { logger } from '../utils/logger.js';

export class BlurDetectionService {
  private readonly DEFAULT_THRESHOLD = 50;

  /**
   * Detects if an image is blurry using Variance of Laplacian method.
   * 
   * @param buffer - Image buffer
   * @param threshold - Custom threshold (lower = more sensitive)
   * @returns Object with blur score and decision
   */
  async detectBlur(
    buffer: Buffer, 
    threshold: number = this.DEFAULT_THRESHOLD
  ): Promise<{
    isBlurry: boolean;
    blurScore: number;
    thresholdUsed: number;
    message: string;
  }> {
    try {
      const blurScore = await this.computeBlurScore(buffer);
      
      const isBlurry = blurScore < threshold;

      return {
        isBlurry,
        blurScore: Math.round(blurScore * 100) / 100, // 2 decimal places
        thresholdUsed: threshold,
        message: isBlurry 
          ? `Image is BLURRY (Score: ${blurScore.toFixed(2)})` 
          : `Image is SHARP (Score: ${blurScore.toFixed(2)})`
      };
    } catch (error) {
      logger.error('Blur detection failed', error as Error);
      throw new Error('Failed to analyze image blur');
    }
  }

  /**
   * Computes Laplacian Variance (Sharpness Score)
   * Higher value = Sharper image
   */
  private async computeBlurScore(buffer: Buffer): Promise<number> {
  // Step 1: Normalize image size for consistent results
  const { data, info } = await sharp(buffer)
    .resize(256, 256, {
      fit: 'inside',
      withoutEnlargement: true
    })
    .grayscale()
    // NOTE: Removed aggressive blur — optional small noise reduction only
    // .blur(0.3)
    .raw()
    .toBuffer({ resolveWithObject: true });

  // Step 2: Apply Laplacian
  const laplacianValues = this.applyLaplacianKernel(
    data,
    info.width,
    info.height
  );

  // Step 3: Compute variance
  let variance = this.computeVariance(laplacianValues);

  // Step 4: Clamp extreme values (noise protection)
  variance = Math.min(variance, 1000);

  logger.debug(
    `Blur Score: ${variance.toFixed(2)} | Size: ${info.width}x${info.height}`
  );

  return variance;
}

  private applyLaplacianKernel(data: Buffer, width: number, height: number): number[] {
    const result: number[] = [];

    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = y * width + x;

        const center = data[idx];
        const top    = data[(y - 1) * width + x];
        const bottom = data[(y + 1) * width + x];
        const left   = data[y * width + (x - 1)];
        const right  = data[y * width + (x + 1)];

        // Laplacian kernel: [0, 1, 0, 1, -4, 1, 0, 1, 0]
        const value = -4 * center + top + bottom + left + right;
        result.push(value);
      }
    }

    return result;
  }

  private computeVariance(values: number[]): number {
    if (values.length === 0) return 0;

    const mean = values.reduce((sum, val) => sum + val, 0) / values.length;
    
    const squaredDiffSum = values.reduce((sum, val) => {
      return sum + Math.pow(val - mean, 2);
    }, 0);

    return squaredDiffSum / values.length; // Population variance
  }

  // Helper for quick check
  async isImageBlurry(buffer: Buffer, threshold?: number): Promise<boolean> {
    const result = await this.detectBlur(buffer, threshold);
    return result.isBlurry;
  }
}

export const blurDetectionService = new BlurDetectionService();