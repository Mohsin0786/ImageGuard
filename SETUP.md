# Setup Guide

## Prerequisites

- Node.js 18.7.0+
- PostgreSQL database (or Neon/Supabase account)
- AWS account with S3 bucket configured
- Git

## Initial Setup

### 1. Clone the Repository

```bash
git clone <your-repo-url>
cd <repo-name>
```

### 2. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Copy environment template
cp .env.example .env

# Edit .env with your actual credentials
# Required variables:
# - DATABASE_URL (PostgreSQL connection string)
# - AWS_ACCESS_KEY_ID
# - AWS_SECRET_ACCESS_KEY
# - AWS_REGION
# - S3_BUCKET_NAME
# - PORT (default: 3000)
# - FRONTEND_URL (default: http://localhost:5173)

# Run database migrations
npm run db:migrate

# Generate Prisma client
npm run db:generate

# Start development server
npm run dev
```

Backend will run on `http://localhost:3000`

### 3. Frontend Setup

```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

Frontend will run on `http://localhost:5173`

### 4. AWS S3 CORS Configuration

**IMPORTANT**: You must configure CORS on your S3 bucket for presigned URL uploads to work.

Go to your S3 bucket → Permissions → CORS configuration and add:

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["PUT", "POST", "GET"],
    "AllowedOrigins": ["http://localhost:5173"],
    "ExposeHeaders": ["ETag"]
  }
]
```

For production, replace `http://localhost:5173` with your production frontend URL.

## Environment Variables

### Backend (.env)

```env
# Database
DATABASE_URL="postgresql://user:password@host:5432/database"

# AWS S3
AWS_ACCESS_KEY_ID="your-access-key"
AWS_SECRET_ACCESS_KEY="your-secret-key"
AWS_REGION="us-east-1"
S3_BUCKET_NAME="your-bucket-name"

# Server
PORT=3000
NODE_ENV=development
FRONTEND_URL="http://localhost:5173"
```

### Frontend (.env) - Optional

```env
VITE_API_URL="http://localhost:3000"
```

## Security Notes

⚠️ **NEVER commit `.env` files to Git!**

- `.env` files are already in `.gitignore`
- Always use `.env.example` as a template
- Share credentials securely (not via Git)
- Rotate AWS keys regularly
- Use IAM roles with minimal permissions

## Troubleshooting

### Database Connection Issues

- Verify PostgreSQL is running
- Check DATABASE_URL format
- Ensure database exists
- Run migrations: `npm run db:migrate`

### S3 Upload Fails with CORS Error

- Verify S3 CORS configuration
- Check AWS credentials
- Ensure bucket name is correct
- Verify region matches

### Port Already in Use

```bash
# Backend (port 3000)
lsof -ti:3000 | xargs kill -9

# Frontend (port 5173)
lsof -ti:5173 | xargs kill -9
```

## Development Workflow

1. Create a new branch: `git checkout -b feature/your-feature`
2. Make changes
3. Test locally
4. Commit: `git commit -m "feat: your feature"`
5. Push: `git push origin feature/your-feature`
6. Create Pull Request

## Useful Commands

```bash
# Backend
npm run dev          # Start dev server
npm run build        # Build for production
npm run db:migrate   # Run database migrations
npm run db:generate  # Generate Prisma client
npm run db:studio    # Open Prisma Studio

# Frontend
npm run dev          # Start dev server
npm run build        # Build for production
npm run preview      # Preview production build
npm run lint         # Run ESLint
```

## Additional Resources

- [Prisma Documentation](https://www.prisma.io/docs)
- [AWS S3 Documentation](https://docs.aws.amazon.com/s3/)
- [Express.js Documentation](https://expressjs.com/)
- [React Documentation](https://react.dev/)
