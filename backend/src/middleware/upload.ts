import multer from 'multer';
import { AppError } from '../utils/errors.js';

/**
 * Multer configuration for file uploads
 * - Stores to /tmp directory
 * - Max file size: 10 MB
 * - Max files: 1
 * - File filter: only image MIME types
 */

export const upload = multer({
  dest: '/tmp',
  limits: {
    fileSize: 10 * 1024 * 1024, // 10 MB
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    // Accept only image MIME types
    const allowedMimes = ['image/jpeg', 'image/png', 'image/heic'];
    
    if (allowedMimes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError(422, 'Invalid file type. Only JPEG, PNG, and HEIC are allowed.'));
    }
  },
});
