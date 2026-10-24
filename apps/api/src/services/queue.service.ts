import Queue from 'bull';
import dotenv from 'dotenv';
import Redis from 'ioredis';

dotenv.config();

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

// Setup connection for ping/health check and application caching
export const redisClient = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

redisClient.on('error', (err) => {
  console.warn('[Redis] Connection warning:', err.message);
});

export const detectQueue = new Queue('detect-species', redisUrl);

export const testQueueConnection = async () => {
  await redisClient.ping();
};
