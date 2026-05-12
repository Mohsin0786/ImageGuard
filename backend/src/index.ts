import express, { Request, Response, NextFunction } from 'express';
import { env } from './config/env.js';
import { helmetMiddleware, corsMiddleware } from './middleware/security.js';
import { logger } from './utils/logger.js';
import { AppError } from './utils/errors.js';
import imagesRouter from './routes/images.js';
import pipelineRouter from './routes/pipelineRoutes.js';

// Initialize Express app
const app = express();

// Apply security middleware
app.use(helmetMiddleware);
app.use(corsMiddleware);
app.use(express.json());

// Health check endpoint
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Mount API routes
app.use('/api/images', imagesRouter);
app.use('/api/pipeline', pipelineRouter);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Global error handler
app.use((err: Error | AppError, req: Request, res: Response, _next: NextFunction) => {
  logger.error('Request error', {
    error: err.message,
    stack: err.stack,
    method: req.method,
    url: req.url,
  });

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      error: err.message,
    });
  }

  // Unhandled errors
  return res.status(500).json({
    error: 'Internal server error',
  });
});

// Start server
const PORT = env.PORT;
app.listen(PORT, () => {
  logger.info(`🚀 Server running on port ${PORT}`);
  logger.info(`Environment: ${env.NODE_ENV}`);
  logger.info(`Frontend URL: ${env.FRONTEND_URL}`);
  logger.info(`✅ AWS Rekognition face detection enabled`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  logger.info('SIGTERM received, shutting down gracefully');
  process.exit(0);
});

process.on('SIGINT', () => {
  logger.info('SIGINT received, shutting down gracefully');
  process.exit(0);
});
