/**
 * End-to-end test script for the media processing pipeline.
 * Emulates the full Postman flow:
 * 1. Request presigned upload URL
 * 2. Upload image directly to S3
 * 3. Complete upload (trigger validation)
 * 4. Poll image validation status until ACCEPTED/REJECTED
 * 5. Poll pipeline status until COMPLETE/FAILED
 * 6. Fetch variants with signed URLs
 *
 * Usage:
 *   npx tsx scripts/testFlow.ts --image=./scripts/test-images/sample.jpg
 *   npx tsx scripts/testFlow.ts  (uses built-in test image)
 */

import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API_BASE = process.env.API_BASE_URL || 'http://localhost:3000';

// Parse --image argument
const imageArg = process.argv.find(a => a.startsWith('--image='));
const imagePath = imageArg
  ? path.resolve(imageArg.split('=')[1])
  : path.join(__dirname, 'test-images', 'sample.jpg');

function log(step: string, msg: string, data?: unknown) {
  const prefix = `\n[${step}]`;
  console.log(prefix, msg);
  if (data) console.log(JSON.stringify(data, null, 2));
}

async function poll<T>(
  label: string,
  fn: () => Promise<T>,
  isDone: (r: T) => boolean,
  intervalMs = 1500,
  timeoutMs = 120000
): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const result = await fn();
    log(label, 'status:', result);
    if (isDone(result)) return result;
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`${label} timed out after ${timeoutMs / 1000}s`);
}

async function run() {
  // ── 0. Check image file exists ──────────────────────────────────────────
  let imageBuffer: Buffer;
  try {
    imageBuffer = await fs.readFile(imagePath) as Buffer;
    log('0', `Using image: ${imagePath} (${imageBuffer.length} bytes)`);
  } catch {
    console.error(`\n❌ Image file not found: ${imagePath}`);
    console.error('Create scripts/test-images/ and add a sample.jpg, or pass --image=<path>');
    process.exit(1);
  }

  // ── 1. Request presigned upload URL ─────────────────────────────────────
  log('1', 'Requesting presigned upload URL...');
  const uploadUrlRes = await fetch(`${API_BASE}/api/images/upload-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename: path.basename(imagePath),
      contentType: 'image/jpeg',
      fileSizeBytes: imageBuffer.length,
    }),
  });

  if (!uploadUrlRes.ok) {
    const err = await uploadUrlRes.text();
    throw new Error(`Upload URL request failed: ${uploadUrlRes.status} ${err}`);
  }

  const { imageId, uploadUrl } = await uploadUrlRes.json();
  log('1', 'Got presigned URL', { imageId, uploadUrl: uploadUrl.substring(0, 80) + '...' });

  // ── 2. Upload image directly to S3 ──────────────────────────────────────
  log('2', 'Uploading image to S3...');
  const s3Res = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: imageBuffer,
  });

  if (!s3Res.ok) {
    const err = await s3Res.text();
    throw new Error(`S3 upload failed: ${s3Res.status} ${err}`);
  }
  log('2', '✅ Image uploaded to S3 successfully');

  // ── 3. Complete upload (trigger validation) ──────────────────────────────
  log('3', 'Completing upload (triggering validation)...');
  const completeRes = await fetch(`${API_BASE}/api/images/complete-upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageId }),
  });

  if (!completeRes.ok) {
    const err = await completeRes.text();
    throw new Error(`Complete upload failed: ${completeRes.status} ${err}`);
  }
  const completeData = await completeRes.json();
  log('3', '✅ Upload completed (202 Accepted)', completeData);

  // ── 4. Poll image validation status ─────────────────────────────────────
  log('4', 'Polling image validation status...');
  const imageStatus = await poll(
    '4',
    async () => {
      const r = await fetch(`${API_BASE}/api/images/${imageId}/status`);
      return r.json();
    },
    (r: any) => r.status === 'ACCEPTED' || r.status === 'REJECTED',
  );

  if (imageStatus.status === 'REJECTED') {
    log('4', `❌ Image REJECTED: ${imageStatus.rejectionReason}`);
    process.exit(1);
  }
  log('4', '✅ Image ACCEPTED — pipeline should be starting');

  // ── 5. Poll pipeline status ──────────────────────────────────────────────
  log('5', 'Polling pipeline status...');
  const pipelineStatus = await poll(
    '5',
    async () => {
      const r = await fetch(`${API_BASE}/api/pipeline/${imageId}`);
      if (r.status === 404) return { status: 'PENDING', currentStage: null };
      return r.json();
    },
    (r: any) => r.status === 'COMPLETE' || r.status === 'FAILED',
    2000,
    180000,
  );

  if (pipelineStatus.status === 'FAILED') {
    log('5', `❌ Pipeline FAILED: ${pipelineStatus.errorReason}`);
    process.exit(1);
  }
  log('5', '✅ Pipeline COMPLETE', {
    compressionRatio: pipelineStatus.compressionRatio?.toFixed(2),
    inputSizeBytes: pipelineStatus.inputSizeBytes,
    outputSizeBytes: pipelineStatus.outputSizeBytes,
  });

  // ── 6. Fetch variants ────────────────────────────────────────────────────
  log('6', 'Fetching variants...');
  const variantsRes = await fetch(`${API_BASE}/api/pipeline/${imageId}/variants`);
  const variantsData = await variantsRes.json();

  log('6', '✅ Variants ready:');
  for (const v of variantsData.variants) {
    console.log(`  ${v.type.padEnd(10)} ${v.width}x${v.height}  ${v.sizeBytes} bytes`);
    console.log(`  URL: ${v.url.substring(0, 80)}...`);
  }

  console.log('\n✅ Full pipeline flow completed successfully!');
  console.log(`   imageId: ${imageId}`);
}

run().catch(err => {
  console.error('\n❌ Test failed:', err.message);
  process.exit(1);
});
