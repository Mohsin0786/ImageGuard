import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface PipelineStatus {
  imageId: string;
  status: string;
  currentStage?: string;
  errorReason?: string;
  compressionRatio?: number;
}

interface TestResult {
  imageId: string;
  success: boolean;
  totalTime: number;
  error?: string;
}

const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000';

async function uploadImage(imagePath: string): Promise<string> {
  const imageBuffer = await fs.readFile(imagePath);
  const filename = path.basename(imagePath);

  // Step 1: Request presigned upload URL
  const initiateResponse = await fetch(`${API_BASE_URL}/api/images/upload-url`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      filename,
      contentType: 'image/jpeg',
      fileSizeBytes: imageBuffer.length,
    }),
  });

  if (!initiateResponse.ok) {
    throw new Error(`Failed to initiate upload: ${initiateResponse.statusText}`);
  }

  const { imageId, uploadUrl } = await initiateResponse.json();

  // Step 2: Upload directly to S3
  const uploadResponse = await fetch(uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: imageBuffer,
  });

  if (!uploadResponse.ok) {
    const err = await uploadResponse.text();
    throw new Error(`Failed to upload to S3: ${uploadResponse.status} ${err}`);
  }

  // Step 3: Complete upload (triggers validation + pipeline)
  const completeResponse = await fetch(`${API_BASE_URL}/api/images/complete-upload`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageId }),
  });

  if (!completeResponse.ok) {
    throw new Error(`Failed to complete upload: ${completeResponse.statusText}`);
  }

  return imageId;
}

async function pollPipelineStatus(imageId: string, maxWaitMs: number = 120000): Promise<PipelineStatus> {
  const startTime = Date.now();
  const pollInterval = 1000; // 1 second

  while (Date.now() - startTime < maxWaitMs) {
    const response = await fetch(`${API_BASE_URL}/api/pipeline/${imageId}`);
    
    if (!response.ok) {
      if (response.status === 404) {
        // Pipeline job not created yet, wait and retry
        await new Promise(resolve => setTimeout(resolve, pollInterval));
        continue;
      }
      throw new Error(`Failed to get pipeline status: ${response.statusText}`);
    }

    const status: PipelineStatus = await response.json();

    if (status.status === 'COMPLETE' || status.status === 'FAILED') {
      return status;
    }

    await new Promise(resolve => setTimeout(resolve, pollInterval));
  }

  throw new Error('Pipeline processing timeout');
}

async function runLoadTest(): Promise<void> {
  console.log(`\n🚀 Starting load test — submitting all images from test-images/...\n`);

  const testImagesDir = path.join(__dirname, 'test-images');
  
  // Check if test-images directory exists
  try {
    await fs.access(testImagesDir);
  } catch {
    console.error(`❌ Test images directory not found: ${testImagesDir}`);
    console.log('Please create a "test-images" directory with sample images.');
    process.exit(1);
  }

  // Read all images from test-images directory
  const files = await fs.readdir(testImagesDir);
  const imageFiles = files.filter(f => /\.(jpg|jpeg|png|heic)$/i.test(f));

  if (imageFiles.length === 0) {
    console.error('❌ No image files found in test-images directory');
    process.exit(1);
  }

  // Use all images found — no cycling, no --count needed
  const imagesToUpload = imageFiles.map(f => path.join(testImagesDir, f));
  const count = imagesToUpload.length;

  console.log(`Found ${count} images — submitting all concurrently\n`);

  const startTime = Date.now();

  // Upload all images concurrently
  console.log('📤 Uploading images...');
  const uploadPromises = imagesToUpload.map(async (imagePath, index) => {
    try {
      const imageId = await uploadImage(imagePath);
      console.log(`✅ Uploaded ${index + 1}/${count} (${path.basename(imagePath)}): ${imageId}`);
      return { imageId, success: true };
    } catch (error: any) {
      console.error(`❌ Failed to upload ${path.basename(imagePath)}:`, error.message);
      return { imageId: '', success: false, error: error.message };
    }
  });

  const uploadResults = await Promise.all(uploadPromises);
  const successfulUploads = uploadResults.filter(r => r.success);

  console.log(`\n✅ Uploaded ${successfulUploads.length}/${count} images successfully\n`);

  if (successfulUploads.length === 0) {
    console.error('❌ No images uploaded successfully');
    process.exit(1);
  }

  // Poll pipeline status for all uploaded images
  console.log('⏳ Waiting for pipeline processing...\n');
  const pollPromises = successfulUploads.map(async ({ imageId }, index) => {
    const pollStartTime = Date.now();
    try {
      const status = await pollPipelineStatus(imageId);
      const totalTime = Date.now() - pollStartTime;
      
      if (status.status === 'COMPLETE') {
        console.log(`✅ Image ${index + 1} completed in ${(totalTime / 1000).toFixed(2)}s`);
        return { imageId, success: true, totalTime };
      } else {
        console.error(`❌ Image ${index + 1} failed: ${status.errorReason}`);
        return { imageId, success: false, totalTime, error: status.errorReason };
      }
    } catch (error: any) {
      const totalTime = Date.now() - pollStartTime;
      console.error(`❌ Image ${index + 1} error:`, error.message);
      return { imageId, success: false, totalTime, error: error.message };
    }
  });

  const results: TestResult[] = await Promise.all(pollPromises);

  const totalTime = Date.now() - startTime;
  const passCount = results.filter(r => r.success).length;
  const failCount = results.filter(r => !r.success).length;
  const avgProcessingTime = results.reduce((sum, r) => sum + r.totalTime, 0) / results.length;

  // Print summary
  console.log('\n' + '='.repeat(60));
  console.log('📊 LOAD TEST SUMMARY');
  console.log('='.repeat(60));
  console.log(`Total images submitted: ${count}`);
  console.log(`Passed: ${passCount}`);
  console.log(`Failed: ${failCount}`);
  console.log(`Total time: ${(totalTime / 1000).toFixed(2)}s`);
  console.log(`Average processing time: ${(avgProcessingTime / 1000).toFixed(2)}s`);
  console.log('='.repeat(60));

  if (failCount > 0) {
    console.log('\n❌ Errors:');
    results.filter(r => !r.success).forEach(r => {
      console.log(`  - ${r.imageId}: ${r.error}`);
    });
  }

  console.log('\n✅ Load test completed\n');
}

// Run
runLoadTest().catch(error => {
  console.error('❌ Load test failed:', error);
  process.exit(1);
});
