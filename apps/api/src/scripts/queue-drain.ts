/**
 * queue-drain.ts — Obliterates pending and failed BullMQ jobs (e.g., after a DB wipe).
 *
 * Refuses to run when NODE_ENV=production unless `--force` is explicitly supplied.
 * Usage:
 *   npm run queue:drain --workspace=@wildlife/api
 *   NODE_ENV=production npm run queue:drain --workspace=@wildlife/api -- --force
 */

import dotenv from 'dotenv';

dotenv.config();

import {
  closeQueueConnections,
  detectQueue,
  DETECT_QUEUE_NAME,
  ingestQueue,
  INGEST_QUEUE_NAME,
} from '../services/queue.service';
import { logger } from '../utils/logger';

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const force = args.includes('--force');
  const dryRun = args.includes('--dry-run');

  if (process.env.NODE_ENV === 'production' && !force) {
    console.error(
      'Refusing to drain BullMQ queues in NODE_ENV=production without --force.'
    );
    process.exitCode = 1;
    return;
  }

  const queues = [
    { name: DETECT_QUEUE_NAME, queue: detectQueue },
    { name: INGEST_QUEUE_NAME, queue: ingestQueue },
  ];

  for (const { name, queue } of queues) {
    const counts = await queue.getJobCounts(
      'waiting',
      'delayed',
      'active',
      'failed',
      'prioritized'
    );
    logger.info({ queue: name, counts, dryRun }, '[queue:drain] Queue snapshot');
    if (dryRun) continue;

    await queue.obliterate({ force: true });
    logger.info({ queue: name }, '[queue:drain] Obliterated pending and failed jobs');
  }
}

main()
  .catch((err) => {
    logger.error({ err }, '[queue:drain] Failed to drain queues');
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeQueueConnections();
  });
