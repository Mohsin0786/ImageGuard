# Media Processing Pipeline

This document describes the scalable media processing pipeline that extends the image upload and validation system.

## Overview

The pipeline automatically processes validated images through three independent stages:
1. **Conversion** - Normalizes images to JPEG format
2. **Compression** - Reduces file size while maintaining quality
3. **Variant Generation** - Creates thumbnail, web, and full-size variants

## Architecture

### Queue System
- **Technology**: BullMQ with Redis
- **Queues**: 3 independent queues (conversion, compression, variant)
- **Workers**: 3 stateless worker processes (independently scalable)

### Data Flow
```
Image ACCEPTED (Part 1)
    ↓
[conversion-queue] → ConversionWorker
    ↓ pipeline/{id}/converted.jpg
[compression-queue] → CompressionWorker
    ↓ pipeline/{id}/compressed.jpg
[variant-queue] → VariantWorker
    ↓ pipeline/{id}/{thumbnail|web|full}.jpg
COMPLETE
```

## Setup

### 1. Environment Variables

Add to your `.env` file:

```bash
# Redis connection (use Redis Cloud or local Redis)
REDIS_URL=redis://your-redis-url:6379

# Worker concurrency (number of concurrent jobs per worker)
PIPELINE_CONCURRENCY=5
```

### 2. Database Migration

The pipeline models are already migrated. If you need to re-run:

```bash
npm run db:migrate
```

### 3. Start Workers

Run each worker in a separate terminal:

```bash
# Terminal 1: Conversion Worker
npm run worker:conversion

# Terminal 2: Compression Worker
npm run worker:compression

# Terminal 3: Variant Worker
npm run worker:variant
```

## API Endpoints

### GET /api/pipeline/:imageId

Get pipeline status for an image.

**Response:**
```json
{
  "imageId": "uuid",
  "status": "PROCESSING",
  "currentStage": "compression",
  "compressionRatio": 0.68,
  "inputSizeBytes": 4200000,
  "outputSizeBytes": 1344000,
  "errorReason": null,
  "variants": []
}
```

**Status values:**
- `PENDING` - Job created, waiting for processing
- `PROCESSING` - Currently being processed
- `COMPLETE` - All variants generated successfully
- `FAILED` - Processing failed (see errorReason)

### GET /api/pipeline/:imageId/variants

Get all generated variants with signed URLs.

**Response:**
```json
{
  "imageId": "uuid",
  "status": "COMPLETE",
  "variants": [
    {
      "type": "thumbnail",
      "url": "https://s3.signed-url...",
      "width": 150,
      "height": 150,
      "sizeBytes": 12400
    },
    {
      "type": "web",
      "url": "https://s3.signed-url...",
      "width": 800,
      "height": 600,
      "sizeBytes": 98000
    },
    {
      "type": "full",
      "url": "https://s3.signed-url...",
      "width": 1920,
      "height": 1440,
      "sizeBytes": 340000
    }
  ]
}
```

**Notes:**
- URLs are signed with 24-hour expiration
- Variants array is empty if status is not COMPLETE
- Returns 404 if pipeline job doesn't exist

## Load Testing

Test the pipeline with concurrent uploads:

```bash
# Create test images directory
mkdir scripts/test-images

# Add sample images (JPEG, PNG, or HEIC)
# Copy some test images to scripts/test-images/

# Run load test with 50 concurrent images
npx tsx scripts/loadTest.ts --count=50
```

The load test will:
1. Upload all images concurrently
2. Poll pipeline status until complete
3. Print summary with pass/fail counts and timing

## Scaling

### Independent Worker Scaling

Each worker can be scaled independently based on workload:

```bash
# Scale compression workers (if compression is the bottleneck)
npm run worker:compression  # Terminal 1
npm run worker:compression  # Terminal 2
npm run worker:compression  # Terminal 3
npm run worker:compression  # Terminal 4
npm run worker:compression  # Terminal 5

# Run fewer conversion workers
npm run worker:conversion   # Terminal 6
npm run worker:conversion   # Terminal 7

# Run single variant worker
npm run worker:variant      # Terminal 8
```

### Monitoring Queue Depth

Check Redis to see queue depths:

```bash
redis-cli
> LLEN bull:conversion-queue:wait
> LLEN bull:compression-queue:wait
> LLEN bull:variant-queue:wait
```

Scale workers for queues with high depth.

## Technical Details

### Conversion Worker
- **Input**: Original image from S3 (images/{id}.jpg)
- **Output**: Normalized JPEG (pipeline/{id}/converted.jpg)
- **Processing**: Converts HEIC/PNG to JPEG, normalizes format
- **Idempotency**: Checks if converted.jpg exists before processing

### Compression Worker
- **Input**: Converted image (pipeline/{id}/converted.jpg)
- **Output**: Compressed JPEG (pipeline/{id}/compressed.jpg)
- **Processing**: Sharp with quality 80, mozjpeg encoder
- **Metrics**: Tracks inputSizeBytes, outputSizeBytes, compressionRatio
- **Idempotency**: Checks if compressed.jpg exists before processing

### Variant Worker
- **Input**: Compressed image (pipeline/{id}/compressed.jpg)
- **Output**: 3 variants (thumbnail, web, full)
- **Processing**:
  - Thumbnail: 150×150 cover fit
  - Web: 800px width, preserve aspect ratio
  - Full: 1920px width, preserve aspect ratio
- **Idempotency**: Uses Prisma upsert on (jobId, variantType)

### Error Handling

All workers implement:
- Try-catch wrapping all operations
- Database status updates on failure
- BullMQ job marking as failed
- No silent failures (errorReason always recorded)
- No propagation to next queue on failure

### Idempotency

All workers are idempotent:
- Conversion/Compression: Check S3 for existing output
- Variant: Check database for existing ImageVariant records
- Safe to reprocess failed jobs without duplicates

## Database Schema

### PipelineJob
```prisma
model PipelineJob {
  id               String         @id @default(uuid())
  imageId          String         @unique
  status           PipelineStatus @default(PENDING)
  currentStage     String?
  errorReason      String?
  inputSizeBytes   Int?
  outputSizeBytes  Int?
  compressionRatio Float?
  createdAt        DateTime       @default(now())
  updatedAt        DateTime       @updatedAt
  variants         ImageVariant[]
}
```

### ImageVariant
```prisma
model ImageVariant {
  id          String   @id @default(uuid())
  jobId       String
  variantType String
  s3Key       String
  width       Int
  height      Int
  sizeBytes   Int
  createdAt   DateTime @default(now())

  @@unique([jobId, variantType])
}
```

## Troubleshooting

### Workers not processing jobs

1. Check Redis connection:
```bash
redis-cli ping
```

2. Check REDIS_URL in .env

3. Restart workers

### Jobs failing

1. Check worker logs for error messages
2. Query database for errorReason:
```sql
SELECT imageId, status, currentStage, errorReason 
FROM "PipelineJob" 
WHERE status = 'FAILED';
```

3. Check S3 permissions

### Slow processing

1. Check queue depths in Redis
2. Scale bottleneck workers
3. Increase PIPELINE_CONCURRENCY
4. Check S3 upload/download speeds

## Design Decisions

### Why BullMQ over p-queue?

Part 1 used p-queue (in-memory, single process). Part 2 requires:
- Durable queues (survive crashes)
- Multiple workers (independent scaling)
- Distributed processing

BullMQ with Redis provides all of these.

### Why quality 80 compression?

Industry standard sweet spot:
- ~60-70% size reduction
- Imperceptible quality loss
- Good balance for web delivery

### Why keep intermediate files?

Retained for debugging:
- `pipeline/{id}/converted.jpg`
- `pipeline/{id}/compressed.jpg`

Can add cleanup later if storage costs become an issue.

### Why separate workers?

Independent scaling based on workload:
- Compression is typically the bottleneck (CPU-intensive)
- Can run 5 compression workers, 2 conversion workers, 1 variant worker
- Optimizes resource usage

## Performance

Expected processing times (single worker):
- Conversion: ~200-500ms
- Compression: ~500-1000ms (CPU-intensive)
- Variant generation: ~800-1200ms (3 variants)
- **Total**: ~1.5-2.5 seconds per image

With 5 workers per stage:
- **Throughput**: ~10-15 images/second
- **50 images**: ~5-10 seconds total
