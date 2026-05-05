# Image Upload & Validation System

A production-grade full-stack application for uploading, validating, and managing images with real-time status updates.

## Architecture Overview

This is a monorepo containing:
- **Backend**: Node.js + Express + TypeScript REST API
- **Frontend**: React + Vite + TypeScript SPA
- **Database**: PostgreSQL (via Prisma ORM)
- **Storage**: AWS S3

### High-Level Architecture

```
┌─────────────┐                                    ┌──────────────┐
│   Frontend  │──────1. Request Upload URL────────▶│   Backend    │
│  (React)    │                                    │  (Express)   │
└─────────────┘                                    └──────────────┘
       │                                                   │
       │                                                   │
       │         ┌──────────────┐                         │
       └────────▶│   AWS S3     │◀────────────────────────┘
    2. Direct   │   Storage    │  3. Download & Validate
       Upload   └──────────────┘
       │
       │         ┌──────────────┐
       └────────▶│  PostgreSQL  │◀────────────────────────┘
    4. Complete │   Database   │  5. Update Status
       Upload   └──────────────┘
```

**Upload Flow (Presigned URL Approach)**:
1. Frontend requests presigned URL from backend
2. Frontend uploads directly to S3 (bypassing server)
3. Backend downloads from S3 temp location for validation
4. Backend moves to accepted/rejected folder based on validation
5. Backend updates database with final status

### Validation Pipeline

The system implements a two-phase validation pipeline:

1. **Synchronous Validation** (during upload):
   - File format validation (JPEG, PNG, HEIC)
   - File size validation (max 10MB)
   - Resolution requirements (800x600 to 4096x4096)
   - HEIC to PNG conversion
   - Initial database record creation

2. **Asynchronous Validation** (background queue):
   - Blur detection using Laplacian variance
   - Duplicate detection using perceptual hashing (pHash)
   - Face detection using AWS Rekognition (multiple faces, small faces)
   - Status updates in database
   - S3 file organization (temp → accepted/rejected folders)

## Key Design Decisions & Tradeoffs

### 1. **PostgreSQL + AWS S3 (Production-Ready)**
- **Why**: Scalable, reliable, industry-standard stack
- **Tradeoff**: Requires external services vs. SQLite + local storage
- **Benefit**: Production-ready from day one, handles concurrent uploads

### 2. **S3 Presigned URLs (Direct Upload)**
- **Why**: Reduces server load, better performance, cost savings
- **Tradeoff**: More complex flow vs. traditional Multer server upload
- **Benefit**: Server doesn't handle file transfer, only validation
- **Flow**: Frontend → S3 (direct) → Backend downloads for validation

### 3. **MVC Architecture (Controller-Service Pattern)**
- **Why**: Separation of concerns, maintainability, testability
- **Tradeoff**: More files vs. everything in routes
- **Benefit**: Routes → Controllers (HTTP) → Services (business logic) → Data layer

### 4. **Two-Phase Validation Pipeline**
- **Why**: Fast user feedback + thorough background validation
- **Tradeoff**: Complexity vs. blocking validation
- **Benefit**: Users get immediate upload confirmation, expensive checks run async

### 5. **Perceptual Hashing for Duplicates**
- **Why**: Detects similar images, not just exact duplicates
- **Tradeoff**: More CPU-intensive than MD5/SHA
- **Benefit**: Catches resized, compressed, or slightly modified duplicates

### 6. **AWS Rekognition for Face Detection**
- **Why**: Production-grade, no model downloads, highly accurate
- **Tradeoff**: AWS dependency + cost vs. local models (face-api.js)
- **Benefit**: Detects multiple faces and small faces reliably

### 7. **Queue-Based Processing (p-queue)**
- **Why**: Controlled concurrency, prevents resource exhaustion
- **Tradeoff**: In-memory queue (lost on restart) vs. Redis/Bull
- **Benefit**: Simple, no additional infrastructure for 2-hour assessment

## Running Locally

### Prerequisites

- Node.js 18.7.0+ (use `nvm use 18` if you have nvm)
- PostgreSQL database (or use Neon/Supabase)
- AWS account with S3 bucket

### 1. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Configure environment variables
cp .env.example .env
# Edit .env with your actual credentials:
# - DATABASE_URL (PostgreSQL connection string)
# - AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION
# - S3_BUCKET_NAME
# - PORT (default: 3000)
# - FRONTEND_URL (default: http://localhost:5173)

# Important: Configure S3 CORS for presigned URL uploads
# Add this CORS configuration to your S3 bucket:
# [
#   {
#     "AllowedHeaders": ["*"],
#     "AllowedMethods": ["PUT", "POST", "GET"],
#     "AllowedOrigins": ["http://localhost:5173"],
#     "ExposeHeaders": ["ETag"]
#   }
# ]

# Run database migrations
npm run db:migrate

# Generate Prisma client
npm run db:generate

# Start development server
npm run dev
```

Backend will run on `http://localhost:3000`

### 2. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

Frontend will run on `http://localhost:5173`

### 3. Test the System

1. Open `http://localhost:5173` in your browser
2. Drag and drop images or click to upload
3. Watch real-time validation status updates
4. View accepted/rejected images in the results panel

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/images/upload-url` | Request presigned URL for S3 upload |
| POST | `/api/images/complete-upload` | Complete upload and start validation |
| GET | `/api/images` | List all images with pagination |
| GET | `/api/images/:id` | Get single image details with signed URL |
| GET | `/api/images/:id/status` | Get validation status (for polling) |
| DELETE | `/api/images/:id` | Soft-delete image and remove from S3 |

## Tech Stack

### Backend
- **Runtime**: Node.js 18+
- **Framework**: Express.js
- **Language**: TypeScript
- **Architecture**: MVC (Controller-Service pattern)
- **Database**: PostgreSQL + Prisma ORM
- **Storage**: AWS S3 (SDK v3) with presigned URLs
- **Image Processing**: Sharp (resize, format conversion, blur detection)
- **Validation**: 
  - Blur detection: Laplacian variance
  - Duplicate detection: pHash + Hamming distance (imghash)
  - Face detection: AWS Rekognition (multiple faces, small faces)
- **Queue**: p-queue (concurrency control)
- **Security**: Helmet, CORS, rate limiting, Zod validation

### Frontend
- **Framework**: React 18
- **Build Tool**: Vite
- **Language**: TypeScript
- **Styling**: Tailwind CSS v3
- **HTTP Client**: Axios
- **State Management**: useReducer


## Project Structure

```
.
├── backend/
│   ├── src/
│   │   ├── config/          # Environment configuration
│   │   ├── controllers/     # HTTP request/response handling
│   │   ├── db/              # Prisma client
│   │   ├── middleware/      # Express middleware
│   │   ├── queue/           # Async validation queue
│   │   ├── routes/          # API routes
│   │   ├── services/        # Business logic (image, storage, validation, etc.)
│   │   ├── types/           # TypeScript declarations
│   │   └── utils/           # Helpers, logger, errors
│   ├── prisma/
│   │   └── schema.prisma    # Database schema
│   ├── ARCHITECTURE.md      # MVC architecture documentation
│   └── package.json
├── frontend/
│   ├── src/
│   │   ├── api/             # API client
│   │   ├── components/      # React components
│   │   ├── state/           # State management
│   │   └── App.tsx          # Main app
│   └── package.json
```

## Security Features

- **Helmet**: Security headers (XSS, clickjacking protection)
- **CORS**: Configured for frontend origin only
- **Rate Limiting**: 100 requests per 15 minutes per IP
- **File Validation**: MIME type and magic number verification
- **Size Limits**: 10MB max file size
- **Input Validation**: Zod schemas for all inputs
- **Signed URLs**: Time-limited S3 access (1 hour expiry)

## Performance Characteristics

- **Upload Speed**: ~500ms-1s for presigned URL generation
- **Direct S3 Upload**: ~1-3 seconds for 5MB image (client → S3)
- **Sync Validation**: ~500ms-1s (format, size, resolution checks)
- **Async Validation**: ~2-5 seconds (blur + duplicate + face detection)
- **Concurrent Uploads**: 3 simultaneous validations (configurable)
- **Database Queries**: Indexed on status, createdAt for fast filtering
- **Frontend Polling**: 2-second intervals for status updates
- **S3 Signed URLs**: 24-hour expiry for security

## Known Limitations

1. **In-Memory Queue**: Validation jobs lost on server restart
2. **No Retry Logic**: Failed validations not automatically retried
3. **No Batch Operations**: One image at a time
4. **No Caching**: Every status check hits database
5. **No Webhooks**: No push notifications for validation completion
6. **Temp File Cleanup**: No scheduled job to clean up orphaned S3 temp files
7. **CORS Configuration**: Requires manual S3 CORS setup for presigned URLs

## License

MIT
