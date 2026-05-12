import { Queue, QueueOptions } from 'bullmq';
import IORedis, { RedisOptions } from 'ioredis';

// Validate environment variables
const REDIS_URL = process.env.REDIS_URL;
if (!REDIS_URL) {
  throw new Error('REDIS_URL environment variable is required');
}

// Per-worker concurrency with CPU-aware defaults:
// - Conversion: light (format detection + one sharp encode) → 3
// - Compression: heaviest sharp operation (mozjpeg) → 2
// - Variant: 3 sharp resizes per job → 2
// Total concurrent sharp operations at defaults: 3+2+2 = 7, manageable on a single core
export const CONVERSION_CONCURRENCY = parseInt(process.env.CONVERSION_CONCURRENCY || '3', 10);
export const COMPRESSION_CONCURRENCY = parseInt(process.env.COMPRESSION_CONCURRENCY || '2', 10);
export const VARIANT_CONCURRENCY = parseInt(process.env.VARIANT_CONCURRENCY || '2', 10);

// Legacy PIPELINE_CONCURRENCY still supported as a fallback
const PIPELINE_CONCURRENCY = parseInt(process.env.PIPELINE_CONCURRENCY || '5', 10);
if (isNaN(PIPELINE_CONCURRENCY) || PIPELINE_CONCURRENCY <= 0) {
  throw new Error('PIPELINE_CONCURRENCY must be a positive integer');
}

// BullMQ requires a separate connection per queue/worker
// Sharing a single connection causes ECONNRESET on Upstash and other managed Redis providers
const redisOptions: RedisOptions = {
  maxRetriesPerRequest: null,
  // TLS required for rediss:// (Upstash, Redis Cloud, etc.)
  tls: REDIS_URL.startsWith('rediss://') ? {} : undefined,
};

// Factory function — each caller gets its own dedicated connection
export function createRedisConnection(): IORedis {
  return new IORedis(REDIS_URL!, redisOptions);
}

// Dedicated connections for each queue (queues need their own connection)
export const conversionQueue = new Queue('conversion-queue', {
  connection: createRedisConnection(),
} as QueueOptions);

export const compressionQueue = new Queue('compression-queue', {
  connection: createRedisConnection(),
} as QueueOptions);

export const variantQueue = new Queue('variant-queue', {
  connection: createRedisConnection(),
} as QueueOptions);

// Keep WORKER_CONCURRENCY export for backward compatibility
export const WORKER_CONCURRENCY = PIPELINE_CONCURRENCY;
