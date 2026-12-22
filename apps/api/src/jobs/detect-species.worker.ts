import { logger } from '../utils/logger';
/**
 * detect-species.worker.ts
 *
 * BullMQ worker processing:
 *  - `detect-species` queue (MegaDetector + SpeciesNet analysis, retries on transient errors)
 *  - `maintenance-sweeper` repeatable job (recovers sightings stuck in 'processing' > 15 min)
 *
 * Retry policy:
 *  - `attempts: 5` with exponential backoff (jobId = sightingId for idempotency)
 *  - Transient failures re-throw so BullMQ retries
 *  - `status = 'ml_failed'` is written ONLY after the final attempt fails
 */

import { Worker, type Job } from 'bullmq';
import { supabase } from '../db/supabase';
import { getObjectBuffer, deleteObject } from '../services/storage.service';
import { analyzeImage } from '../services/ml-client.service';
import {
  bullConnection,
  DETECT_QUEUE_NAME,
  enqueueDetectJob,
  INGEST_QUEUE_NAME,
  MAX_DETECT_ATTEMPTS,
  scheduleStuckSightingsSweeper,
  SWEEPER_QUEUE_NAME,
  type DetectSpeciesJobData,
  type IngestMediaJobData,
} from '../services/queue.service';
import { processIngestJob } from './ingest-media.worker';
import { getOrCreateSpecies } from '../services/taxonomy.service';
import { publishProjectEvent } from '../services/events.service';
import { orphanedJobsTotal } from '../services/observability.service';
import { parseLocationPoint } from '../services/location-privacy.service';
import { classifyDayNight, resolveEffectiveTimezone } from '../utils/time';

export type { DetectSpeciesJobData };

const CONFIDENCE_THRESHOLD = 0.7;
export const STUCK_PROCESSING_THRESHOLD_MS = 15 * 60 * 1000;

export async function processDetectJob(job: Job<DetectSpeciesJobData>): Promise<void> {
  const { sightingId, s3ObjectKey, projectId, emptyFramePolicy, mimeType, originalFilename } =
    job.data;
  const maxAttempts = job.opts?.attempts ?? MAX_DETECT_ATTEMPTS;
  const attemptNumber = (job.attemptsMade ?? 0) + 1;
  const isFinalAttempt = attemptNumber >= maxAttempts;

  logger.info(
    `[Worker] Processing job ${job.id} (attempt ${attemptNumber}/${maxAttempts}) — sighting ${sightingId}`
  );

  // ── Step 1: Claim sighting atomically (allow retries when attemptsMade > 0) ──
  const claimStatuses = (job.attemptsMade ?? 0) > 0 ? ['unprocessed', 'processing'] : ['unprocessed'];
  const { data: claimedSighting, error: updateError } = await supabase
    .from('sightings')
    .update({ status: 'processing', updated_at: new Date().toISOString() })
    .eq('id', sightingId)
    .in('status', claimStatuses)
    .select()
    .single();

  if (updateError || !claimedSighting) {
    const { data: existsRow } = await supabase
      .from('sightings')
      .select('id, status')
      .eq('id', sightingId)
      .maybeSingle();

    if (!existsRow) {
      orphanedJobsTotal.inc({ queue: DETECT_QUEUE_NAME });
      logger.warn(
        { jobId: job.id, sightingId, queue: DETECT_QUEUE_NAME },
        '[Worker] Sighting not found (orphaned job); completing without retry.'
      );
      return;
    }

    logger.info(
      `[Worker] Sighting ${sightingId} is already processing (status=${existsRow.status}). Skipping.`
    );
    return;
  }

  void publishProjectEvent(projectId, {
    type: 'sighting.status_changed',
    sightingId,
    status: 'processing',
  });

  try {
    // ── Step 2: Fetch sanitized image from S3 ─────────────────────────────────
    const imageBuffer = await getObjectBuffer(s3ObjectKey);

    // ── Step 3: Run Unified ML Analysis Pipeline ──────────────────────────────
    const analysis = await analyzeImage(imageBuffer, mimeType, originalFilename);
    logger.info(
      `[Worker] Analysis result for ${sightingId}: animal_detected=${analysis.animal_detected}, max_conf=${analysis.max_confidence}, time=${analysis.inference_time_ms}ms`
    );

    const existingMeta = (claimedSighting.metadata as Record<string, unknown>) || {};
    const captureDate = claimedSighting.timestamp ? new Date(claimedSighting.timestamp) : new Date();

    const [projRes, camRes] = await Promise.all([
      supabase.from('projects').select('timezone').eq('id', projectId).maybeSingle(),
      claimedSighting.camera_id
        ? supabase.from('cameras').select('timezone, location').eq('id', claimedSighting.camera_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);

    const effectiveTz = resolveEffectiveTimezone(
      (camRes.data as { timezone?: string | null } | null)?.timezone ||
        ((existingMeta.capture_time as { timezone?: string } | undefined)?.timezone ?? null),
      (projRes.data as { timezone?: string | null } | null)?.timezone
    );
    const point =
      parseLocationPoint(claimedSighting.location) ||
      parseLocationPoint((camRes.data as { location?: unknown } | null)?.location);
    const daylight = classifyDayNight(
      captureDate,
      effectiveTz,
      point ? { lat: point.coordinates[1], lng: point.coordinates[0] } : null
    );
    const triageStatus = daylight.isDaylight ? 'routine_staff' : 'unverified';

    const modelProvenance = analysis.model_info ?? undefined;
    const classifiedAt = new Date().toISOString();

    if (!analysis.animal_detected) {
      if (analysis.human_activity?.detected) {
        const metadata = {
          ...existingMeta,
          detection: {
            animal_detected: false,
            max_confidence: analysis.max_confidence,
            boxes: analysis.boxes,
          },
          human_activity: {
            detected: true,
            type: analysis.human_activity.type,
            person_count: analysis.human_activity.person_count,
            vehicle_count: analysis.human_activity.vehicle_count,
            max_confidence: analysis.human_activity.max_confidence,
            triage_status: triageStatus,
            daylight,
          },
          daylight,
          ...(modelProvenance ? { model_provenance: modelProvenance } : {}),
          original_filename: originalFilename,
          empty_frame_policy: emptyFramePolicy,
          inference_time_ms: analysis.inference_time_ms,
        };
        await supabase
          .from('sightings')
          .update({ status: 'needs_review', metadata })
          .eq('id', sightingId);
        void publishProjectEvent(projectId, {
          type: 'sighting.status_changed',
          sightingId,
          status: 'needs_review',
        });
        return;
      }

      if (emptyFramePolicy === 'discard') {
        await deleteObject(s3ObjectKey);
        await supabase.from('sightings').delete().eq('id', sightingId);
        void publishProjectEvent(projectId, {
          type: 'sighting.deleted',
          sightingId,
        });
      } else {
        const metadata = {
          ...existingMeta,
          detection: {
            animal_detected: false,
            max_confidence: 0,
            boxes: [],
          },
          daylight,
          ...(modelProvenance ? { model_provenance: modelProvenance } : {}),
          original_filename: originalFilename,
          empty_frame_policy: emptyFramePolicy,
          inference_time_ms: analysis.inference_time_ms,
        };
        await supabase
          .from('sightings')
          .update({ status: 'empty', metadata })
          .eq('id', sightingId);
        void publishProjectEvent(projectId, {
          type: 'sighting.status_changed',
          sightingId,
          status: 'empty',
        });
      }
      return;
    }

    const classification = analysis.classification || {
      species: 'unknown',
      confidence: 0.0,
      top5: [],
    };

    let speciesId: string | null = null;
    if (classification.species && classification.species !== 'unknown') {
      try {
        const sp = await getOrCreateSpecies(classification.species);
        speciesId = sp.id;
      } catch (err) {
        logger.error({ err: err }, `[Worker] Failed to map species for ${classification.species}:`);
      }
    }

    const finalStatus =
      classification.confidence >= CONFIDENCE_THRESHOLD ? 'auto_tagged' : 'needs_review';

    const metadata = {
      ...existingMeta,
      detection: {
        animal_detected: true,
        max_confidence: analysis.max_confidence,
        boxes: analysis.boxes,
      },
      human_activity: analysis.human_activity?.detected
        ? {
            detected: true,
            type: analysis.human_activity.type,
            person_count: analysis.human_activity.person_count,
            vehicle_count: analysis.human_activity.vehicle_count,
            max_confidence: analysis.human_activity.max_confidence,
            triage_status: triageStatus,
            daylight,
          }
        : undefined,
      daylight,
      classification: {
        species: classification.species,
        confidence: classification.confidence,
        top5: classification.top5,
      },
      ...(modelProvenance ? { model_provenance: modelProvenance } : {}),
      classified_at: classifiedAt,
      original_filename: originalFilename,
      empty_frame_policy: emptyFramePolicy,
      confidence_threshold: CONFIDENCE_THRESHOLD,
      inference_time_ms: analysis.inference_time_ms,
    };

    await supabase
      .from('sightings')
      .update({
        status: finalStatus,
        metadata,
        species_id: speciesId,
      })
      .eq('id', sightingId);

    void publishProjectEvent(projectId, {
      type: 'sighting.status_changed',
      sightingId,
      status: finalStatus,
    });
  } catch (err) {
    const existingMeta = (claimedSighting?.metadata as Record<string, unknown>) || {};
    const errMsg = err instanceof Error ? err.message : String(err);

    if (isFinalAttempt) {
      // Only mark ml_failed after the FINAL retry attempt is exhausted
      logger.error(`[Worker] Final attempt ${attemptNumber}/${maxAttempts} failed for ${sightingId}: ${errMsg}`);
      await supabase
        .from('sightings')
        .update({
          status: 'ml_failed',
          metadata: {
            ...existingMeta,
            ml_error: errMsg,
            ml_attempts: attemptNumber,
            original_filename: originalFilename,
          },
        })
        .eq('id', sightingId);
      void publishProjectEvent(projectId, {
        type: 'sighting.status_changed',
        sightingId,
        status: 'ml_failed',
      });
    } else {
      logger.warn(
        `[Worker] Transient ML failure on attempt ${attemptNumber}/${maxAttempts} for ${sightingId}: ${errMsg}. Retrying via BullMQ.`
      );
      await supabase
        .from('sightings')
        .update({
          metadata: {
            ...existingMeta,
            last_ml_error: errMsg,
            ml_attempts: attemptNumber,
          },
        })
        .eq('id', sightingId);
    }

    // Always re-throw so BullMQ tracks retry/backoff or moves to failed set
    throw err;
  }
}

/**
 * Finds sightings stuck in 'processing' longer than STUCK_PROCESSING_THRESHOLD_MS (15 min),
 * resets them to 'unprocessed', and re-enqueues them idempotently.
 */
export async function sweepStuckSightings(nowMs: number = Date.now()): Promise<number> {
  const cutoffIso = new Date(nowMs - STUCK_PROCESSING_THRESHOLD_MS).toISOString();

  const { data: stuckRows, error } = await supabase
    .from('sightings')
    .select('id, project_id, s3_object_key, metadata, updated_at')
    .eq('status', 'processing')
    .lt('updated_at', cutoffIso);

  if (error || !stuckRows || stuckRows.length === 0) {
    return 0;
  }

  let recovered = 0;
  for (const row of stuckRows) {
    if (!row.s3_object_key) continue;

    const { error: resetErr } = await supabase
      .from('sightings')
      .update({ status: 'unprocessed', updated_at: new Date(nowMs).toISOString() })
      .eq('id', row.id)
      .eq('status', 'processing');

    if (resetErr) continue;

    const meta = (row.metadata as Record<string, unknown>) || {};
    await enqueueDetectJob(
      {
        sightingId: row.id,
        s3ObjectKey: row.s3_object_key,
        projectId: row.project_id,
        emptyFramePolicy: (meta.empty_frame_policy as 'keep' | 'discard') || 'keep',
        mimeType: (meta.mime_type as string) || 'image/jpeg',
        originalFilename: (meta.original_filename as string) || 'recovered.jpg',
      },
      { forceRescan: true }
    );
    void publishProjectEvent(row.project_id, {
      type: 'sighting.status_changed',
      sightingId: row.id,
      status: 'unprocessed',
    });
    recovered++;
  }

  if (recovered > 0) {
    logger.info(`[Sweeper] Recovered ${recovered} stuck sighting(s) back to unprocessed.`);
  }
  return recovered;
}

async function getRecommendedConcurrency(): Promise<number> {
  const override = process.env.ML_CONCURRENCY_OVERRIDE;
  if (override && !isNaN(Number(override))) {
    const n = Math.max(1, Number(override));
    logger.info(`[Worker] ML_CONCURRENCY_OVERRIDE set — concurrency=${n}`);
    return n;
  }

  const mlUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
  try {
    const res = await fetch(`${mlUrl}/health`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = (await res.json()) as { device?: string; recommended_concurrency?: number };
    const concurrency = Math.max(1, body.recommended_concurrency ?? 1);
    logger.info(`[Worker] ML service device: ${body.device ?? 'unknown'} → concurrency=${concurrency}`);
    return concurrency;
  } catch (err) {
    logger.warn(`[Worker] Could not reach ML /health — defaulting to concurrency=1. Error: ${err}`);
    return 1;
  }
}

export interface RunningWorkers {
  detectWorker: Worker<DetectSpeciesJobData>;
  ingestWorker: Worker<IngestMediaJobData>;
  sweeperWorker: Worker;
  close: () => Promise<void>;
}

export async function startDetectWorker(): Promise<RunningWorkers> {
  const concurrency = await getRecommendedConcurrency();

  const detectWorker = new Worker<DetectSpeciesJobData>(DETECT_QUEUE_NAME, processDetectJob, {
    connection: bullConnection,
    concurrency,
  });

  detectWorker.on('completed', (job) => {
    logger.info(`[Worker] Job ${job.id} completed.`);
  });

  detectWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message }, '[Worker] Job failed');
  });

  const ingestWorker = new Worker<IngestMediaJobData>(INGEST_QUEUE_NAME, processIngestJob, {
    connection: bullConnection,
    concurrency: 2,
  });

  ingestWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, attemptsMade: job?.attemptsMade, err: err.message }, '[IngestWorker] Job failed');
  });

  const sweeperWorker = new Worker(
    SWEEPER_QUEUE_NAME,
    async () => {
      await sweepStuckSightings();
    },
    { connection: bullConnection, concurrency: 1 }
  );

  sweeperWorker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, err: err.message }, '[Sweeper] Job failed');
  });

  await scheduleStuckSightingsSweeper();

  logger.info(`[Worker] BullMQ detect-species (concurrency=${concurrency}), ingest-media (concurrency=2), and 5-min sweeper started.`);

  return {
    detectWorker,
    ingestWorker,
    sweeperWorker,
    close: async () => {
      // close() stops accepting new jobs and waits for currently running jobs to finish
      await Promise.allSettled([detectWorker.close(), ingestWorker.close(), sweeperWorker.close()]);
    },
  };
}
