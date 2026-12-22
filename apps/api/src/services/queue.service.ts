import { logger } from '../utils/logger';
import { Queue, type ConnectionOptions, type JobsOptions } from 'bullmq';
import dotenv from 'dotenv';
import Redis from 'ioredis';

dotenv.config();

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';

export function buildRedisConnectionOptions(urlString: string = redisUrl): ConnectionOptions {
  try {
    const parsed = new URL(urlString);
    const db = parsed.pathname && parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : undefined;
    return {
      host: parsed.hostname || '127.0.0.1',
      port: parsed.port ? Number(parsed.port) : 6379,
      username: parsed.username ? decodeURIComponent(parsed.username) : undefined,
      password: parsed.password ? decodeURIComponent(parsed.password) : undefined,
      db: Number.isFinite(db) ? db : undefined,
      tls: parsed.protocol === 'rediss:' ? {} : undefined,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
  } catch {
    return {
      host: '127.0.0.1',
      port: 6379,
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
    };
  }
}

// Setup shared connection for ping/health check, caching, pub/sub publish, and rate limiting
export const redisClient = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  lazyConnect: true,
});

redisClient.on('error', (err) => {
  logger.warn({ err: err.message }, '[Redis] Connection warning');
});

export const bullConnection = buildRedisConnectionOptions(redisUrl);

export const DETECT_QUEUE_NAME = 'detect-species';
export const INGEST_QUEUE_NAME = 'ingest-media';
export const SWEEPER_QUEUE_NAME = 'maintenance-sweeper';
export const MAX_DETECT_ATTEMPTS = 5;

export const DEFAULT_DETECT_JOB_OPTIONS: JobsOptions = {
  attempts: MAX_DETECT_ATTEMPTS,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: {
    age: 24 * 3600, // 24 hours
    count: 1000,
  },
  removeOnFail: {
    age: 7 * 24 * 3600, // 7 days
  },
};

export interface DetectSpeciesJobData {
  sightingId: string;
  s3ObjectKey: string;
  projectId: string;
  emptyFramePolicy: 'keep' | 'discard';
  mimeType: string;
  originalFilename: string;
}

export const detectQueue = new Queue<DetectSpeciesJobData>(DETECT_QUEUE_NAME, {
  connection: bullConnection,
  defaultJobOptions: DEFAULT_DETECT_JOB_OPTIONS,
});

export interface IngestMediaJobData {
  sightingId: string;
  stagingObjectKey: string;
  projectId: string;
  mimeType: string;
  originalFilename: string;
  emptyFramePolicy: 'keep' | 'discard';
  cameraId?: string | null;
  manualLat?: number | null;
  manualLng?: number | null;
}

export const ingestQueue = new Queue<IngestMediaJobData>(INGEST_QUEUE_NAME, {
  connection: bullConnection,
  defaultJobOptions: DEFAULT_DETECT_JOB_OPTIONS,
});

export const sweeperQueue = new Queue(SWEEPER_QUEUE_NAME, {
  connection: bullConnection,
  defaultJobOptions: {
    removeOnComplete: { age: 3600, count: 50 },
    removeOnFail: { age: 24 * 3600 },
  },
});

/**
 * Enqueues a detect-species job idempotently using `jobId = sightingId`.
 * Pass `forceRescan: true` to clear any prior terminal job with the same ID first.
 */
export async function enqueueDetectJob(
  data: DetectSpeciesJobData,
  options: { forceRescan?: boolean } = {}
): Promise<void> {
  if (options.forceRescan) {
    try {
      const existing = await detectQueue.getJob(data.sightingId);
      if (existing) {
        const state = await existing.getState();
        if (state === 'completed' || state === 'failed') {
          await existing.remove();
        }
      }
    } catch {
      // Non-fatal; add below will deduplicate if still active
    }
  }

  await detectQueue.add('detect-species', data, {
    ...DEFAULT_DETECT_JOB_OPTIONS,
    jobId: data.sightingId,
  });
}

export async function enqueueIngestJob(data: IngestMediaJobData): Promise<void> {
  await ingestQueue.add('ingest-media', data, {
    ...DEFAULT_DETECT_JOB_OPTIONS,
    jobId: `ingest-${data.sightingId}`,
  });
}

/**
 * Schedules the repeatable stuck-sightings sweeper job (every 5 minutes).
 */
export async function scheduleStuckSightingsSweeper(): Promise<void> {
  await sweeperQueue.upsertJobScheduler(
    'sweep-stuck-sightings',
    { every: 5 * 60 * 1000 },
    { name: 'sweep-stuck', data: {} }
  );
}

export const testQueueConnection = async () => {
  await redisClient.ping();
};

export async function closeQueueConnections(): Promise<void> {
  await Promise.allSettled([
    detectQueue.close(),
    ingestQueue.close(),
    sweeperQueue.close(),
    redisClient.quit().catch(() => {
      redisClient.disconnect();
    }),
  ]);
}
