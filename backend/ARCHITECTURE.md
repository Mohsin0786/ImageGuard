# Backend Architecture - MVC Pattern

## 📐 Architecture Overview

This backend follows the **MVC (Model-View-Controller)** pattern, specifically adapted for REST APIs:

```
┌─────────────────────────────────────────────────────────┐
│                     HTTP Request                         │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│  ROUTES (routes/images.ts)                              │
│  - Define HTTP endpoints                                 │
│  - Apply middleware (rate limiting, auth)                │
│  - Route to appropriate controller                       │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│  CONTROLLER (controllers/imageController.ts)            │
│  - Parse & validate HTTP requests                        │
│  - Call service methods                                  │
│  - Format HTTP responses                                 │
│  - Handle errors & status codes                          │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│  SERVICE (services/imageService.ts)                     │
│  - Core business logic                                   │
│  - Orchestrate operations                                │
│  - Coordinate with other services                        │
│  - Transaction management                                │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│  SPECIALIZED SERVICES                                    │
│  - validationService: Image validation logic             │
│  - storageService: S3 operations                         │
│  - faceDetectionService: AWS Rekognition                 │
│  - blurDetectionService: Blur detection                  │
│  - hashService: Duplicate detection                      │
└────────────────────┬────────────────────────────────────┘
                     │
                     ▼
┌─────────────────────────────────────────────────────────┐
│  DATA LAYER                                              │
│  - Prisma ORM (database)                                 │
│  - AWS S3 (file storage)                                 │
└─────────────────────────────────────────────────────────┘
```

---

## 🗂️ Directory Structure

```
backend/src/
├── routes/
│   └── images.ts              ← HTTP routing only
├── controllers/
│   └── imageController.ts     ← Request/response handling
├── services/
│   ├── imageService.ts        ← Core business logic
│   ├── validationService.ts   ← Validation logic
│   ├── storageService.ts      ← S3 operations
│   ├── faceDetectionService.ts← Face detection
│   ├── blurDetectionService.ts← Blur detection
│   └── hashService.ts         ← Duplicate detection
├── middleware/
│   ├── security.ts            ← Rate limiting, CORS, helmet
│   └── upload.ts              ← Multer configuration (legacy)
├── queue/
│   └── validationQueue.ts     ← Background job queue
├── db/
│   └── prisma.ts              ← Database client
├── utils/
│   ├── errors.ts              ← Error handling
│   └── logger.ts              ← Logging
└── index.ts                   ← Express app setup
```

---

## 📋 Layer Responsibilities

### 1. **Routes Layer** (`routes/images.ts`)

**Purpose:** Define HTTP endpoints and apply middleware

**Responsibilities:**
- ✅ Define HTTP routes (GET, POST, DELETE)
- ✅ Apply middleware (rate limiting, authentication)
- ✅ Delegate to controller methods
- ❌ NO business logic
- ❌ NO database queries
- ❌ NO validation logic

**Example:**
```typescript
router.post(
  '/upload-url',
  uploadRateLimiter,  // Middleware
  asyncHandler(imageController.requestUploadUrl.bind(imageController))
);
```

---

### 2. **Controller Layer** (`controllers/imageController.ts`)

**Purpose:** Handle HTTP request/response cycle

**Responsibilities:**
- ✅ Parse request parameters (body, query, params)
- ✅ Validate input using Zod schemas
- ✅ Call appropriate service methods
- ✅ Format responses (JSON, status codes)
- ✅ Handle errors and return appropriate HTTP codes
- ❌ NO business logic
- ❌ NO database queries
- ❌ NO external API calls

**Example:**
```typescript
async requestUploadUrl(req: Request, res: Response, next: NextFunction) {
  try {
    // 1. Validate input
    const validatedData = uploadRequestSchema.parse(req.body);
    
    // 2. Call service
    const result = await imageService.requestUploadUrl(validatedData);
    
    // 3. Format response
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
```

---

### 3. **Service Layer** (`services/imageService.ts`)

**Purpose:** Core business logic and orchestration

**Responsibilities:**
- ✅ Implement business logic
- ✅ Orchestrate operations across multiple services
- ✅ Manage transactions
- ✅ Coordinate with database and external services
- ✅ Return domain objects (not HTTP responses)
- ❌ NO HTTP-specific code (req, res, status codes)
- ❌ NO request parsing

**Example:**
```typescript
async requestUploadUrl(request: UploadUrlRequest): Promise<UploadUrlResponse> {
  // 1. Create database record
  const image = await prisma.image.create({...});
  
  // 2. Generate presigned URL
  const presignedUrl = await storageService.getPresignedUploadUrl(...);
  
  // 3. Return domain object
  return {
    imageId: image.id,
    uploadUrl: presignedUrl,
    expiresIn: 300,
  };
}
```

---

### 4. **Specialized Services**

**Purpose:** Focused, single-responsibility services

#### **validationService.ts**
- Image format validation
- Resolution checks
- HEIC conversion
- Orchestrate sync/async validation

#### **storageService.ts**
- S3 upload/download
- Presigned URL generation
- File deletion
- File moving (temp → final)

#### **faceDetectionService.ts**
- AWS Rekognition integration
- Multiple face detection
- Small face detection

#### **blurDetectionService.ts**
- Laplacian variance calculation
- Blur threshold checking

#### **hashService.ts**
- Perceptual hash computation
- Hamming distance calculation
- Duplicate detection

---

## 🔄 Request Flow Example

### Example: Upload Image

```
1. HTTP Request
   POST /api/images/upload-url
   Body: { filename, contentType, fileSizeBytes }
   
   ↓

2. Route (routes/images.ts)
   - Apply rate limiting middleware
   - Route to controller.requestUploadUrl()
   
   ↓

3. Controller (controllers/imageController.ts)
   - Validate request body with Zod
   - Call imageService.requestUploadUrl()
   - Format response as JSON
   
   ↓

4. Service (services/imageService.ts)
   - Create database record (Prisma)
   - Call storageService.getPresignedUploadUrl()
   - Return domain object
   
   ↓

5. Specialized Service (services/storageService.ts)
   - Generate S3 presigned URL
   - Return URL string
   
   ↓

6. Response
   { imageId, uploadUrl, expiresIn }
```

---

## ✅ Benefits of This Architecture

### 1. **Separation of Concerns**
- Each layer has a single, well-defined responsibility
- Easy to understand and maintain
- Changes in one layer don't affect others

### 2. **Testability**
```typescript
// Test controller without service
const mockService = { requestUploadUrl: jest.fn() };

// Test service without controller
const result = await imageService.requestUploadUrl({...});

// Test specialized services independently
const hash = await hashService.computeHash(buffer);
```

### 3. **Reusability**
```typescript
// Service methods can be called from:
- HTTP controllers
- CLI commands
- Background jobs
- WebSocket handlers
- GraphQL resolvers
```

### 4. **Maintainability**
- Clear file structure
- Easy to find code
- Consistent patterns
- Self-documenting

### 5. **Scalability**
- Easy to add new endpoints (routes)
- Easy to add new business logic (services)
- Easy to swap implementations (e.g., S3 → GCS)

---

## 🎯 Design Principles

### 1. **Single Responsibility Principle (SRP)**
Each class/module has one reason to change:
- Routes: HTTP routing changes
- Controllers: Request/response format changes
- Services: Business logic changes

### 2. **Dependency Inversion Principle (DIP)**
High-level modules don't depend on low-level modules:
```typescript
// Good: Service depends on interface
class ImageService {
  constructor(private storage: IStorageService) {}
}

// Bad: Service depends on concrete implementation
class ImageService {
  constructor(private s3: S3Client) {}
}
```

### 3. **Don't Repeat Yourself (DRY)**
Common logic extracted to services:
- Validation logic → validationService
- Storage logic → storageService
- Error handling → utils/errors

### 4. **Keep It Simple, Stupid (KISS)**
- Clear, readable code
- No over-engineering
- Pragmatic solutions

---

## 🔧 How to Add a New Feature

### Example: Add "Favorite" Feature

#### 1. Update Route (`routes/images.ts`)
```typescript
router.post(
  '/:id/favorite',
  asyncHandler(imageController.favoriteImage.bind(imageController))
);
```

#### 2. Add Controller Method (`controllers/imageController.ts`)
```typescript
async favoriteImage(req: Request, res: Response, next: NextFunction) {
  try {
    const { id } = req.params;
    await imageService.favoriteImage(id);
    res.status(200).json({ success: true });
  } catch (error) {
    next(error);
  }
}
```

#### 3. Add Service Method (`services/imageService.ts`)
```typescript
async favoriteImage(imageId: string): Promise<void> {
  const image = await prisma.image.findUnique({ where: { id: imageId } });
  if (!image) throw new AppError(404, 'Image not found');
  
  await prisma.image.update({
    where: { id: imageId },
    data: { isFavorite: true },
  });
}
```

#### 4. Update Database Schema (`prisma/schema.prisma`)
```prisma
model Image {
  // ... existing fields
  isFavorite Boolean @default(false)
}
```

---

## 🧪 Testing Strategy

### Unit Tests
```typescript
// Test service in isolation
describe('ImageService', () => {
  it('should create presigned URL', async () => {
    const result = await imageService.requestUploadUrl({...});
    expect(result.uploadUrl).toBeDefined();
  });
});
```

### Integration Tests
```typescript
// Test controller + service + database
describe('POST /api/images/upload-url', () => {
  it('should return presigned URL', async () => {
    const response = await request(app)
      .post('/api/images/upload-url')
      .send({...});
    expect(response.status).toBe(200);
  });
});
```

### E2E Tests
```typescript
// Test entire flow
describe('Image Upload Flow', () => {
  it('should upload and validate image', async () => {
    // 1. Request URL
    // 2. Upload to S3
    // 3. Complete upload
    // 4. Poll status
    // 5. Verify accepted
  });
});
```

---

## 📊 Comparison: Before vs After

### Before (Everything in Routes)
```typescript
// routes/images.ts (200+ lines)
router.post('/upload-url', async (req, res) => {
  // ❌ Validation logic
  const { filename, contentType, fileSizeBytes } = uploadRequestSchema.parse(req.body);
  
  // ❌ Business logic
  const image = await prisma.image.create({...});
  
  // ❌ External API calls
  const presignedUrl = await storageService.getPresignedUploadUrl(...);
  
  // ❌ Response formatting
  res.status(200).json({...});
});
```

**Problems:**
- ❌ Hard to test
- ❌ Hard to reuse
- ❌ Hard to maintain
- ❌ Mixed concerns

### After (Proper MVC)
```typescript
// routes/images.ts (50 lines)
router.post('/upload-url', asyncHandler(
  imageController.requestUploadUrl.bind(imageController)
));

// controllers/imageController.ts (100 lines)
async requestUploadUrl(req, res, next) {
  const data = uploadRequestSchema.parse(req.body);
  const result = await imageService.requestUploadUrl(data);
  res.status(200).json(result);
}

// services/imageService.ts (150 lines)
async requestUploadUrl(request) {
  const image = await prisma.image.create({...});
  const url = await storageService.getPresignedUploadUrl(...);
  return { imageId: image.id, uploadUrl: url, expiresIn: 300 };
}
```

**Benefits:**
- ✅ Easy to test
- ✅ Easy to reuse
- ✅ Easy to maintain
- ✅ Clear separation

---

## 🎓 Summary

This architecture follows industry best practices:

✅ **MVC Pattern** - Clear separation of concerns
✅ **Service Layer** - Reusable business logic
✅ **Single Responsibility** - Each layer has one job
✅ **Testability** - Easy to unit test each layer
✅ **Maintainability** - Easy to find and modify code
✅ **Scalability** - Easy to add new features

**Key Takeaway:** Good architecture makes code easier to understand, test, and maintain. The initial investment in structure pays off as the project grows.
