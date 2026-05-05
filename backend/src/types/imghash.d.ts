declare module 'imghash' {
  /**
   * Compute perceptual hash of an image
   * @param src - Image buffer or file path
   * @param bits - Hash size (default: 8)
   * @param format - Output format: 'hex' or 'binary' (default: 'hex')
   * @returns Promise resolving to hash string
   */
  export function hash(
    src: Buffer | string,
    bits?: number,
    format?: 'hex' | 'binary'
  ): Promise<string>;

  /**
   * Compute Hamming distance between two hashes
   * @param hash1 - First hash string
   * @param hash2 - Second hash string
   * @returns Hamming distance (number of differing bits)
   */
  export function distance(hash1: string, hash2: string): number;
}
