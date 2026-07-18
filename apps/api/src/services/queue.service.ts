import { Queue } from 'bullmq';
import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

const connection = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

connection.on('error', (err) => {
  console.warn('[Redis] Connection warning:', err.message);
});

export const detectQueue = new Queue('detect-species', { connection });

export const testQueueConnection = async () => {
  await connection.ping();
};
