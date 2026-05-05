import * as imghash from 'imghash';
import { logger } from '../utils/logger.js';

/**
 * Hash Service for duplicate detection using perceptual hashing (pHash)
 * 
 * pHash generates a hash based on image visual content
 * Similar images have similar hashes (low Hamming distance)
 */

export class HashService {
  private readonly DUPLICATE_THRESHOLD = 10; // Hamming distance threshold

  /**
   * Compute perceptual hash of image
   * Returns 64-bit hash as hex string
   */
  async computeHash(buffer: Buffer): Promise<string> {
    try {
      const hash = await imghash.hash(buffer, 16, 'hex');
      logger.debug(`Computed pHash: ${hash}`);
      return hash;
    } catch (error) {
      logger.error('Failed to compute pHash', error as Error);
      throw error;
    }
  }

  /**
   * Compute Hamming distance between two hashes
   * Returns number of differing bits
   */
  computeHammingDistance(hash1: string, hash2: string): number {
    if (hash1.length !== hash2.length) {
      throw new Error('Hash lengths must match');
    }

    let distance = 0;
    
    for (let i = 0; i < hash1.length; i++) {
      const xor = parseInt(hash1[i], 16) ^ parseInt(hash2[i], 16);
      // Count set bits
      distance += xor.toString(2).split('1').length - 1;
    }
    
    return distance;
  }

  /**
   * Check if two hashes indicate duplicate images
   */
  isDuplicate(hash1: string, hash2: string): boolean {
    const distance = this.computeHammingDistance(hash1, hash2);
    return distance < this.DUPLICATE_THRESHOLD;
  }
}

export const hashService = new HashService();
