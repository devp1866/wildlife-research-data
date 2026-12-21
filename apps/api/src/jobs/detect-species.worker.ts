/**
 * detect-species.worker.ts
 *
 * Bull worker that processes the 'detect-species' queue.
 * (Switched to Bull instead of BullMQ for Redis 3.x support on Windows dev environment)
 *
 * Flow (per Architecture.md §3.1):
 *   1. Fetch image from S3
 *   2. Call FastAPI /detect (MegaDetector)
 *   3a. No animal → status='empty' (default keep) or delete if policy='discard'
 *   3b. Animal detected → call FastAPI /classify on the best bounding box
 *   4. Write species + confidence + bounding boxes into sightings.metadata (JSONB)
 *   5. Set status='needs_review' (confidence < threshold) or 'auto_tagged'
 *
 * Error handling (per rules.md §3):
 *   - Any exception during ML → status='ml_failed', sighting preserved
 *   - The upload is NEVER lost because ML failed
 *
 * Confidence threshold: 0.7 (documented in memory.md)
 *   - < 0.7  → 'needs_review'   (human must verify)
 *   - ≥ 0.7  → 'auto_tagged'    (still shown in explorer; can still be verified)
 */

import { Job } from 'bull';
import { supabase } from '../db/supabase';
import { getObjectBuffer, deleteObject } from '../services/storage.service';
import { analyzeImage } from '../services/ml-client.service';
import { detectQueue } from '../services/queue.service';
import { getOrCreateSpecies } from '../services/taxonomy.service';
import { publishProjectEvent } from '../services/events.service';
import { parseLocationPoint } from '../services/location-privacy.service';
import { classifyDayNight, resolveEffectiveTimezone } from '../utils/time';

export interface DetectSpeciesJobData {
  sightingId: string;
  s3ObjectKey: string;
  projectId: string;
  emptyFramePolicy: 'keep' | 'discard';
  mimeType: string;
  originalFilename: string;
}

const CONFIDENCE_THRESHOLD = 0.7;

async function processJob(job: Job<DetectSpeciesJobData>): Promise<void> {
  const { sightingId, s3ObjectKey, projectId, emptyFramePolicy, mimeType, originalFilename } =
    job.data;

  console.log(`[Worker] Processing job ${job.id} — sighting ${sightingId}`);

  // ── Step 1: Update status to 'processing' (Atomic) ──────────────────────
  const { data: updatedSighting, error: updateError } = await supabase
    .from('sightings')
    .update({ status: 'processing' })
    .eq('id', sightingId)
    .eq('status', 'unprocessed')
    .select()
    .single();

  if (updateError || !updatedSighting) {
    console.log(`[Worker] Sighting ${sightingId} is already processing or not found. Skipping.`);
    return;
  }

  void publishProjectEvent(projectId, {
    type: 'sighting.status_changed',
    sightingId,
    status: 'processing',
  });

  try {
    // ── Step 2: Fetch image from S3 ───────────────────────────────────────────
    const imageBuffer = await getObjectBuffer(s3ObjectKey);

    // ── Step 3: Run Unified ML Analysis Pipeline (MegaDetector + SpeciesNet) ──
    const analysis = await analyzeImage(imageBuffer, mimeType, originalFilename);
    console.log(`[Worker] Analysis result for ${sightingId}: animal_detected=${analysis.animal_detected}, max_conf=${analysis.max_confidence}, time=${analysis.inference_time_ms}ms`);

    const existingMeta = (updatedSighting.metadata as Record<string, unknown>) || {};
    const captureDate = updatedSighting.timestamp ? new Date(updatedSighting.timestamp) : new Date();

    // Resolve camera/project IANA timezone and coordinates for suncalc day/night triage
    const [projRes, camRes] = await Promise.all([
      supabase.from('projects').select('timezone').eq('id', projectId).maybeSingle(),
      updatedSighting.camera_id
        ? supabase.from('cameras').select('timezone, location').eq('id', updatedSighting.camera_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const effectiveTz = resolveEffectiveTimezone(
      (camRes.data as { timezone?: string | null } | null)?.timezone ||
        ((existingMeta.capture_time as { timezone?: string } | undefined)?.timezone ?? null),
      (projRes.data as { timezone?: string | null } | null)?.timezone
    );
    const point =
      parseLocationPoint(updatedSighting.location) ||
      parseLocationPoint((camRes.data as { location?: unknown } | null)?.location);
    const daylight = classifyDayNight(
      captureDate,
      effectiveTz,
      point ? { lat: point.coordinates[1], lng: point.coordinates[0] } : null
    );
    const triageStatus = daylight.isDaylight ? 'routine_staff' : 'unverified';

    if (!analysis.animal_detected) {
      // Check if human or vehicle activity was detected
      if (analysis.human_activity?.detected) {
        console.log(`[Worker] Human/vehicle activity detected for ${sightingId}: type=${analysis.human_activity.type}, triage=${triageStatus}`);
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
        console.log(`[Worker] Sighting ${sightingId} saved as human_activity (triage=${triageStatus}).`);
        return;
      }

      // ── No animal and no human detected ─────────────────────────────────
      if (emptyFramePolicy === 'discard') {
        // Delete S3 object and sighting row (user opted in to discarding)
        console.log(`[Worker] Policy=discard, removing sighting ${sightingId} and S3 object`);
        await deleteObject(s3ObjectKey);
        await supabase.from('sightings').delete().eq('id', sightingId);
        void publishProjectEvent(projectId, {
          type: 'sighting.deleted',
          sightingId,
        });
        console.log(`[Worker] Sighting ${sightingId} discarded per empty-frame policy.`);
      } else {
        // Keep — mark as 'empty', leave sighting fully intact
        const metadata = {
          ...existingMeta,
          detection: {
            animal_detected: false,
            max_confidence: 0,
            boxes: [],
          },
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
        console.log(`[Worker] Sighting ${sightingId} marked as empty (keep policy).`);
      }
      return;
    }

    // ── Step 4: Animal detected — process classification result ────────────────
    const classification = analysis.classification || {
      species: 'unknown',
      confidence: 0.0,
      top5: [],
    };
    console.log(`[Worker] Classification: species=${classification.species}, confidence=${classification.confidence}`);

    // ── Step 4.5: Map to database species record via GBIF Taxonomy Resolver ──
    let speciesId: string | null = null;
    if (classification.species && classification.species !== 'unknown') {
      try {
        const sp = await getOrCreateSpecies(classification.species);
        speciesId = sp.id;
      } catch (err) {
        console.error(`[Worker] Failed to map species to DB for ${classification.species}:`, err);
        // Continue anyway so we don't fail the job just because species lookup failed
      }
    }

    // ── Step 5: Determine final status ────────────────────────────────────────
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

    console.log(`[Worker] Sighting ${sightingId} → status=${finalStatus}`);
  } catch (err) {
    // ── ML failure: mark as ml_failed — NEVER lose the sighting ──────────────
    console.error(`[Worker] ML pipeline failed for sighting ${sightingId}:`, err);
    const existingMeta = (updatedSighting?.metadata as Record<string, unknown>) || {};
    await supabase
      .from('sightings')
      .update({
        status: 'ml_failed',
        metadata: {
          ...existingMeta,
          ml_error: err instanceof Error ? err.message : String(err),
          original_filename: originalFilename,
        },
      })
      .eq('id', sightingId);
    void publishProjectEvent(projectId, {
      type: 'sighting.status_changed',
      sightingId,
      status: 'ml_failed',
    });
  }
}

async function getRecommendedConcurrency(): Promise<number> {
  // Allow manual override via env var (for advanced users)
  const override = process.env.ML_CONCURRENCY_OVERRIDE;
  if (override && !isNaN(Number(override))) {
    const n = Number(override);
    console.log(`[Worker] ML_CONCURRENCY_OVERRIDE set — using concurrency=${n}`);
    return n;
  }

  const mlUrl = process.env.ML_SERVICE_URL || 'http://127.0.0.1:8000';
  try {
    const res = await fetch(`${mlUrl}/health`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json() as { device?: string; recommended_concurrency?: number };
    const concurrency = body.recommended_concurrency ?? 1;
    console.log(`[Worker] ML service device: ${body.device ?? 'unknown'} → concurrency=${concurrency}`);
    return concurrency;
  } catch (err) {
    console.warn(`[Worker] Could not reach ML service health endpoint — defaulting to concurrency=1 (CPU-safe). Error: ${err}`);
    return 1; // Always safe fallback for CPU-only
  }
}

export async function startDetectWorker() {
  const concurrency = await getRecommendedConcurrency();

  detectQueue.process('detect-species', concurrency, processJob);

  detectQueue.on('completed', (job) => {
    console.log(`[Worker] Job ${job.id} completed.`);
  });

  detectQueue.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job.id} failed:`, err.message);
  });

  console.log(`[Worker] detect-species worker started (concurrency=${concurrency}).`);
  return detectQueue;
}
