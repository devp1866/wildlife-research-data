/**
 * worker.ts — Standalone BullMQ worker process entrypoint (`npm run worker`).
 * Keeps heavy ML orchestration isolated from the HTTP API process.
 */

import dns from 'node:dns';
import dotenv from 'dotenv';

dns.setDefaultResultOrder('ipv4first');
dotenv.config();

import { assertObfuscationConfig } from './services/location-privacy.service';
import { assertCertSigningConfig } from './services/audit.service';
import { closeQueueConnections } from './services/queue.service';
import { closeEventsSubscriber } from './services/events.service';
import { startDetectWorker, type RunningWorkers } from './jobs/detect-species.worker';

try {
  assertObfuscationConfig();
  assertCertSigningConfig();
} catch (err) {
  console.error(`[worker] Security configuration error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}

let running: RunningWorkers | null = null;
let shuttingDown = false;

async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[worker] Received ${signal}. Stopping job intake and draining active jobs...`);
  try {
    if (running) {
      await running.close();
    }
    await Promise.allSettled([closeEventsSubscriber(), closeQueueConnections()]);
    console.log('[worker] Graceful shutdown complete.');
    process.exit(0);
  } catch (err) {
    console.error('[worker] Error during shutdown:', err);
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
    console.error('[worker] Failed to start worker:', err);
    process.exit(1);
  });
