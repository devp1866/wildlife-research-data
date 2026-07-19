import Queue from 'bull';
import dotenv from 'dotenv';
import Redis from 'ioredis';

dotenv.config();

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

// Setup connection for ping/health check if needed
const connection = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
});

connection.on('error', (err) => {
  console.warn('[Redis] Connection warning:', err.message);
});

export const detectQueue = new Queue('detect-species', redisUrl);

export const testQueueConnection = async () => {
  await connection.ping();
};
