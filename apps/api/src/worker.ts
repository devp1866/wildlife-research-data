/**
 * worker.ts — Standalone BullMQ worker process entrypoint (`npm run worker`).
 * Keeps heavy ML orchestration isolated from the HTTP API process.
 */

import dns from 'node:dns';
import dotenv from 'dotenv';

dns.setDefaultResultOrder('ipv4first');
dotenv.config();

import { parseConfig } from './config';
import { logger } from './utils/logger';
import { closeQueueConnections } from './services/queue.service';
import { closeEventsSubscriber } from './services/events.service';
import { startDetectWorker, type RunningWorkers } from './jobs/detect-species.worker';

try {
  parseConfig(process.env);
} catch (err) {
  logger.fatal(`[worker] ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

let running: RunningWorkers | null = null;
let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Worker received shutdown signal; draining active jobs');
  try {
    if (running) {
      await running.close();
    }
    await Promise.allSettled([closeEventsSubscriber(), closeQueueConnections()]);
    logger.info('Worker graceful shutdown complete');
    process.exit(0);
  } catch (err) {
    logger.error({ err }, 'Worker error during shutdown');
    process.exit(1);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

startDetectWorker()
  .then((w) => {
    running = w;
  })
  .catch((err) => {
    logger.fatal({ err }, 'Failed to start worker');
    process.exit(1);
  });
