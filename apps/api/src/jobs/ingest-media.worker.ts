import { logger } from '../utils/logger';
/**
 * ingest-media.worker.ts
 *
 * BullMQ worker step processing direct-to-S3 staged uploads (`ingest-media` queue):
 *   1. Fetch staged object from S3 (`projects/{projectId}/staging/...`)
 *   2. Enforce 50 MB cap and validate magic bytes (reject + delete invalid uploads)
 *   3. Extract EXIF metadata in camera's IANA timezone (GPS stored ONLY in DB)
 *   4. Strip EXIF/GPS metadata via media-sanitizer.service.ts
 *   5. Compute raw file hash (dedupe) & sanitized media_sha256 (provenance)
 *   6. Store sanitized object + WebP thumbnail, delete staging object
 *   7. Update sighting row, assign burst sequence, publish SSE, enqueue ML job
 */

import crypto from 'node:crypto';
import { type Job } from 'bullmq';
import { supabase } from '../db/supabase';
import {
  deleteObject,
  generateThumbnailBuffer,
  getObjectBuffer,
  MAX_UPLOAD_BYTES,
  uploadObject,
} from '../services/storage.service';
import { sanitizeMediaBuffer } from '../services/media-sanitizer.service';
import { APIError } from '../middleware/error.middleware';
import { parseMediaExif } from '../utils/exif';
import { parseWkbPoint } from '../utils/geo';
import { SAFE_MEDIA_EXT, validateMagicBytes } from '../utils/security';
import { resolveEffectiveTimezone } from '../utils/time';
import {
  enqueueDetectJob,
  INGEST_QUEUE_NAME,
  type IngestMediaJobData,
} from '../services/queue.service';
import { assignRealtimeSequence } from '../services/sequence.service';
import { publishProjectEvent } from '../services/events.service';
import { orphanedJobsTotal } from '../services/observability.service';

export async function processIngestJob(job: Job<IngestMediaJobData>): Promise<void> {
  const {
    sightingId,
    stagingObjectKey,
    projectId,
    mimeType,
    originalFilename,
    emptyFramePolicy,
    cameraId,
    manualLat,
    manualLng,
  } = job.data;

  // Enforce staging prefix isolation
  if (!stagingObjectKey.startsWith(`projects/${projectId}/staging/`)) {
    throw new Error(`Invalid staging object key scope: ${stagingObjectKey}`);
  }

  // Queue hygiene: if the sighting was deleted (e.g., data wipe), clean up staging
  // object best-effort, warn once, increment metric, and complete without retry.
  const { data: sightingRow, error: lookupError } = await supabase
    .from('sightings')
    .select('id')
    .eq('id', sightingId)
    .eq('project_id', projectId)
    .maybeSingle();

  if (!lookupError && !sightingRow) {
    await deleteObject(stagingObjectKey).catch(() => {});
    orphanedJobsTotal.inc({ queue: INGEST_QUEUE_NAME });
    logger.warn(
      { jobId: job.id, sightingId, projectId, queue: INGEST_QUEUE_NAME },
      '[IngestWorker] Sighting not found (orphaned job); completing without retry.'
    );
    return;
  }

  const rawBuffer = await getObjectBuffer(stagingObjectKey);

  // Validate size & magic bytes before touching DB or ML
  if (rawBuffer.length === 0 || rawBuffer.length > MAX_UPLOAD_BYTES) {
    await deleteObject(stagingObjectKey).catch(() => {});
    await supabase
      .from('sightings')
      .update({
        status: 'ml_failed',
        metadata: {
          original_filename: originalFilename,
          ingest_error: 'File size exceeds 50 MB limit or is empty.',
          ingest_error_code: 'INVALID_FILE_SIZE',
        },
      })
      .eq('id', sightingId)
      .eq('project_id', projectId);
    void publishProjectEvent(projectId, { type: 'sighting.status_changed', sightingId, status: 'ml_failed' });
    return;
  }

  if (!validateMagicBytes(rawBuffer, mimeType, 'media', originalFilename)) {
    await deleteObject(stagingObjectKey).catch(() => {});
    await supabase
      .from('sightings')
      .update({
        status: 'ml_failed',
        metadata: {
          original_filename: originalFilename,
          ingest_error: 'File content does not match declared media signature.',
          ingest_error_code: 'INVALID_FILE_SIGNATURE',
        },
      })
      .eq('id', sightingId)
      .eq('project_id', projectId);
    void publishProjectEvent(projectId, { type: 'sighting.status_changed', sightingId, status: 'ml_failed' });
    return;
  }

  // Resolve timezone + optional camera location
  const [projRes, camRes] = await Promise.all([
    supabase.from('projects').select('timezone').eq('id', projectId).maybeSingle(),
    cameraId
      ? supabase.from('cameras').select('location, timezone').eq('id', cameraId).eq('project_id', projectId).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const effectiveTimezone = resolveEffectiveTimezone(
    (camRes.data as { timezone?: string | null } | null)?.timezone,
    (projRes.data as { timezone?: string | null } | null)?.timezone
  );

  // 1. Extract EXIF first (GPS goes ONLY into DB)
  const exifData = await parseMediaExif(rawBuffer, effectiveTimezone);
  const captureTimestamp = exifData.captureTimestamp || new Date().toISOString();

  // 2. Sanitize media bytes (fail closed if MP4 cannot be stripped)
  let sanitized: Awaited<ReturnType<typeof sanitizeMediaBuffer>>;
  try {
    sanitized = await sanitizeMediaBuffer(rawBuffer, mimeType);
  } catch (err) {
    if (err instanceof APIError && err.code === 'VIDEO_SANITIZATION_UNAVAILABLE') {
      await deleteObject(stagingObjectKey).catch(() => {});
      await supabase
        .from('sightings')
        .update({
          status: 'ml_failed',
          metadata: {
            original_filename: originalFilename,
            ingest_error: err.message,
            ingest_error_code: err.code,
          },
        })
        .eq('id', sightingId)
        .eq('project_id', projectId);
      void publishProjectEvent(projectId, { type: 'sighting.status_changed', sightingId, status: 'ml_failed' });
      return;
    }
    throw err;
  }
  const rawHash = crypto.createHash('sha256').update(rawBuffer).digest('hex');
  const mediaSha256 = crypto.createHash('sha256').update(sanitized.buffer).digest('hex');

  // 3. Dedupe by hash within the project
  const { data: existingRows } = await supabase
    .from('sightings')
    .select('s3_object_key, metadata, media_sha256')
    .eq('project_id', projectId)
    .not('s3_object_key', 'is', null)
    .neq('id', sightingId)
    .limit(200);

  const duplicate = existingRows?.find((row) => {
    const meta = (row.metadata as Record<string, unknown>) || {};
    return (
      row.media_sha256 === mediaSha256 ||
      meta.media_sha256 === mediaSha256 ||
      meta.file_hash === rawHash
    );
  });

  let finalKey = '';
  let thumbKey: string | null = null;

  if (duplicate && duplicate.s3_object_key) {
    finalKey = duplicate.s3_object_key as string;
    thumbKey = ((duplicate.metadata as Record<string, unknown>)?.thumbnail_key as string) || null;
  } else {
    const ext = SAFE_MEDIA_EXT[mimeType] || '.bin';
    const uuid = crypto.randomUUID();
    finalKey = `projects/${projectId}/${uuid}${ext}`;

    const tasks: Promise<unknown>[] = [uploadObject(finalKey, sanitized.buffer, mimeType)];
    if (mimeType.startsWith('image/')) {
      try {
        const thumbBuffer = await generateThumbnailBuffer(sanitized.buffer, 400, 300, 80);
        thumbKey = `projects/${projectId}/thumbs/${uuid}_thumb.webp`;
        tasks.push(uploadObject(thumbKey, thumbBuffer, 'image/webp'));
      } catch (err) {
        logger.warn({ err: err }, '[IngestWorker] Thumbnail generation notice:');
      }
    }
    await Promise.all(tasks);
  }

  // Delete untrusted staging object now that sanitized object is persisted
  await deleteObject(stagingObjectKey).catch(() => {});

  // 4. Write-time location resolution: manual > camera > EXIF GPS
  let locationPoint: string | null = null;
  let locationSource: 'camera' | 'manual' | null = null;

  if (
    typeof manualLat === 'number' &&
    typeof manualLng === 'number' &&
    Number.isFinite(manualLat) &&
    Number.isFinite(manualLng) &&
    manualLat >= -90 &&
    manualLat <= 90 &&
    manualLng >= -180 &&
    manualLng <= 180
  ) {
    locationPoint = `POINT(${manualLng} ${manualLat})`;
    locationSource = 'manual';
  } else if ((camRes.data as { location?: unknown } | null)?.location) {
    const rawLoc = (camRes.data as { location?: unknown }).location;
    const camLoc = typeof rawLoc === 'string' ? parseWkbPoint(rawLoc) : (rawLoc as { coordinates?: [number, number] });
    if (camLoc?.coordinates) {
      locationPoint = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
      locationSource = 'camera';
    }
  }

  if (!locationPoint && exifData.latitude !== undefined && exifData.longitude !== undefined) {
    locationPoint = `POINT(${exifData.longitude} ${exifData.latitude})`;
    locationSource = 'camera';
  }

  const metadata = {
    empty_frame_policy: emptyFramePolicy || 'keep',
    original_filename: originalFilename,
    mime_type: mimeType,
    file_size: sanitized.buffer.length,
    file_hash: rawHash,
    media_sha256: mediaSha256,
    thumbnail_key: thumbKey,
    media_sanitization: {
      stripped: sanitized.stripped,
      verified: sanitized.verified,
      method: sanitized.method,
    },
    capture_time: {
      utc: captureTimestamp,
      local: exifData.captureLocalTimestamp ?? null,
      offset: exifData.captureOffset ?? null,
      timezone: exifData.captureTimezone ?? effectiveTimezone,
    },
    exif: {
      make: exifData.make,
      model: exifData.model,
      lens: exifData.lensModel,
      iso: exifData.iso,
      f_number: exifData.fNumber,
      exposure_time: exifData.exposureTime,
      flash: exifData.flash,
      temperature_c: exifData.temperatureC,
      moon_phase: exifData.moonPhase,
      captured_at: exifData.captureTimestamp,
      captured_local: exifData.captureLocalTimestamp ?? null,
      utc_offset: exifData.captureOffset ?? null,
      timezone: exifData.captureTimezone ?? effectiveTimezone,
    },
  };

  await supabase
    .from('sightings')
    .update({
      s3_object_key: finalKey,
      media_sha256: mediaSha256,
      location: locationPoint,
      location_source: locationSource,
      timestamp: captureTimestamp,
      status: 'unprocessed',
      metadata,
    })
    .eq('id', sightingId)
    .eq('project_id', projectId);

  assignRealtimeSequence({
    id: sightingId,
    project_id: projectId,
    camera_id: cameraId || null,
    timestamp: captureTimestamp,
    metadata,
  })
    .then(async (seqInfo) => {
      if (seqInfo) {
        await supabase
          .from('sightings')
          .update({ metadata: { ...metadata, sequence: seqInfo } })
          .eq('id', sightingId);
      }
    })
    .catch((err) => logger.warn({ err: err }, '[IngestWorker] Sequence notice:'));

  void publishProjectEvent(projectId, {
    type: 'sighting.updated',
    sightingId,
    status: 'unprocessed',
  });

  // Enqueue ML detection on the sanitized final object
  await enqueueDetectJob({
    sightingId,
    s3ObjectKey: finalKey,
    projectId,
    emptyFramePolicy,
    mimeType,
    originalFilename,
  });
}
