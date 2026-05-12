import { PrismaClient } from '@prisma/client';
import { logger } from '../utils/logger.js';

// Singleton Prisma client
// Prevents multiple instances in development with hot reload

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
}

export const prisma = global.prisma || new PrismaClient({
  log: ['error', 'warn'],
  datasources: {
    db: {
      url: process.env.DATABASE_URL,
    },
  },
});

if (process.env.NODE_ENV !== 'production') {
  global.prisma = prisma;
}

// Graceful shutdown
process.on('beforeExit', async () => {
  logger.info('Disconnecting Prisma client');
  await prisma.$disconnect();
});

logger.info('Prisma client initialized');
