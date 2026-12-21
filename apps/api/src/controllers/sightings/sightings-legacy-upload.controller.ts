import { Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { supabase } from '../../db/supabase';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { logger } from '../../utils/logger';
import { uploadObject, generateThumbnailBuffer } from '../../services/storage.service';
import { enqueueDetectJob } from '../../services/queue.service';
import { parseWkbPoint } from '../../utils/geo';
import { parseMediaExif } from '../../utils/exif';
import { assignRealtimeSequence } from '../../services/sequence.service';
import { loadProjectPrivacyContext, redactPointForContext } from '../../services/location-privacy.service';
import { sanitizeMediaBuffer } from '../../services/media-sanitizer.service';
import { publishProjectEvent } from '../../services/events.service';
import { resolveEffectiveTimezone } from '../../utils/time';
import { assertResourceInProject, SAFE_MEDIA_EXT, sanitizeFilename, validateMagicBytes } from '../../utils/security';

/** Deprecated multipart upload handler; enabled only when ENABLE_LEGACY_MULTIPART_UPLOAD=true. */
export const uploadMedia = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder_id, empty_frame_policy, camera_id, manual_lat, manual_lng } = req.body;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    // Validation
    const allowedMimeTypes = Object.keys(SAFE_MEDIA_EXT);
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return res.status(400).json({ error: 'Invalid file type. Only JPEG, PNG, WEBP, and MP4 are allowed.' });
    }

    if (!validateMagicBytes(file.buffer, file.mimetype, 'media', file.originalname)) {
      return res.status(422).json({ error: 'File content does not match declared media signature.' });
    }

    if (file.size > 50 * 1024 * 1024) { // 50MB max
      return res.status(400).json({ error: 'File size exceeds 50MB limit.' });
    }

    if (folder_id) {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }

    // Upload to S3 with canonical safe extension derived from verified MIME
    const ext = SAFE_MEDIA_EXT[file.mimetype] || '.bin';
    const safeOriginalName = sanitizeFilename(file.originalname);

    // 0. Resolve effective IANA timezone (camera.timezone -> project.timezone -> UTC)
    const [projTzRes, camTzRes] = await Promise.all([
      supabase.from('projects').select('timezone').eq('id', projectId).maybeSingle(),
      camera_id
        ? supabase.from('cameras').select('location, timezone').eq('id', camera_id).eq('project_id', projectId).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    const effectiveTimezone = resolveEffectiveTimezone(
      (camTzRes.data as { timezone?: string | null } | null)?.timezone,
      (projTzRes.data as { timezone?: string | null } | null)?.timezone
    );

    // 1. Parse camera trap EXIF metadata FIRST in the camera's IANA timezone so GPS
    //    coordinates live ONLY in the DB and timestamps are independent of server TZ.
    const exifData = await parseMediaExif(file.buffer, effectiveTimezone);
    const captureTimestamp = exifData.captureTimestamp || new Date().toISOString();

    // 2. Sanitize media buffer before storing to S3 or generating thumbnails
    const sanitizedMedia = await sanitizeMediaBuffer(file.buffer, file.mimetype);
    const mediaSha256 = crypto.createHash('sha256').update(sanitizedMedia.buffer).digest('hex');

    // Calculate raw upload hash for duplicate detection
    const hashSum = crypto.createHash('sha256');
    hashSum.update(file.buffer);
    const fileHash = hashSum.digest('hex');

    // Check for duplicate in the same project
    const { data: existingSighting } = await supabase
      .from('sightings')
      .select('s3_object_key, metadata')
      .eq('project_id', projectId)
      .not('s3_object_key', 'is', null)
      .limit(100); // Check recent sightings to prevent scanning massive DBs

    const duplicate = existingSighting?.find(s => {
      const meta = (s.metadata as Record<string, unknown>) || {};
      return meta.file_hash === fileHash || meta.media_sha256 === mediaSha256;
    });

    let key = '';
    let thumbKey: string | null = null;
    if (duplicate && duplicate.s3_object_key) {
      key = duplicate.s3_object_key;
      thumbKey = ((duplicate.metadata as Record<string, unknown>)?.thumbnail_key as string) || null;
    } else {
      const uuid = crypto.randomUUID();
      key = `projects/${projectId}/${uuid}${ext}`;

      const uploadTasks: Promise<any>[] = [uploadObject(key, sanitizedMedia.buffer, file.mimetype)];

      // High-performance dual-resolution: generate compact 400x300 WebP thumbnail from sanitized buffer
      if (file.mimetype.startsWith('image/')) {
        try {
          const thumbBuffer = await generateThumbnailBuffer(sanitizedMedia.buffer, 400, 300, 80);
          thumbKey = `projects/${projectId}/thumbs/${uuid}_thumb.webp`;
          uploadTasks.push(uploadObject(thumbKey, thumbBuffer, 'image/webp'));
        } catch (thumbErr) {
          logger.warn({ err: thumbErr }, '[UploadMedia] Thumbnail generation notice:');
        }
      }

      await Promise.all(uploadTasks);
    }

    // Write-time location resolution (Architecture.md §3.7):
    // Priority: manual coordinates > camera inheritance > EXIF GPS > no location.
    let locationPoint: string | null = null;
    let locationSource: 'camera' | 'manual' | null = null;

    if (manual_lat !== undefined && manual_lng !== undefined) {
      const lat = Number(manual_lat);
      const lng = Number(manual_lng);
      if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
        locationPoint = `POINT(${lng} ${lat})`;
        locationSource = 'manual';
      }
    } else if (camera_id) {
      const camera = camTzRes.data as { location?: unknown } | null;

      if (camera?.location) {
        let camLoc = camera.location as { coordinates?: [number, number] } | null;
        if (typeof camera.location === 'string') {
          camLoc = parseWkbPoint(camera.location);
        }
        if (camLoc?.coordinates) {
          locationPoint = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
          locationSource = 'camera';
        }
      }
    }

    if (!locationPoint && exifData.latitude !== undefined && exifData.longitude !== undefined) {
      locationPoint = `POINT(${exifData.longitude} ${exifData.latitude})`;
      locationSource = 'camera';
    }

    // Metadata
    const metadata = {
      empty_frame_policy: empty_frame_policy || 'keep',
      original_filename: safeOriginalName,
      mime_type: file.mimetype,
      file_size: sanitizedMedia.buffer.length,
      file_hash: fileHash,
      media_sha256: mediaSha256,
      thumbnail_key: thumbKey,
      media_sanitization: {
        stripped: sanitizedMedia.stripped,
        verified: sanitizedMedia.verified,
        method: sanitizedMedia.method,
        ...(sanitizedMedia.limitationNote ? { limitation_note: sanitizedMedia.limitationNote } : {}),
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
      }
    };

    // Create Sighting Row
    const { data: sighting, error } = await supabase
      .from('sightings')
      .insert({
        project_id: projectId,
        folder_id: folder_id || null,
        camera_id: camera_id || null,
        s3_object_key: key,
        media_sha256: mediaSha256,
        location: locationPoint,
        location_source: locationSource,
        status: 'unprocessed',
        timestamp: captureTimestamp,
        metadata
      })
      .select()
      .single();

    if (error) {
      // Best effort cleanup if DB insert fails
      logger.error({ err: error }, 'DB Insert failed, should delete S3 object');
      throw error;
    }

    // Assign real-time burst sequence in background
    assignRealtimeSequence({
      id: sighting.id,
      project_id: projectId,
      camera_id: sighting.camera_id,
      timestamp: sighting.timestamp,
      metadata: sighting.metadata as Record<string, unknown>,
    }).then(async (seqInfo) => {
      if (seqInfo) {
        await supabase
          .from('sightings')
          .update({
            metadata: {
              ...(sighting.metadata as Record<string, unknown>),
              sequence: seqInfo,
            },
          })
          .eq('id', sighting.id);
      }
    }).catch(err => logger.warn({ err: err }, '[UploadMedia] Sequence assignment notice:'));

    // Enqueue the ML detection job (non-blocking — upload response doesn't wait for ML)
    const emptyFramePolicy = (metadata.empty_frame_policy as 'keep' | 'discard') || 'keep';
    await enqueueDetectJob({
      sightingId: sighting.id,
      s3ObjectKey: key,
      projectId,
      emptyFramePolicy,
      mimeType: file.mimetype,
      originalFilename: safeOriginalName,
    });

    void publishProjectEvent(projectId, {
      type: 'sighting.created',
      sightingId: sighting.id,
      status: sighting.status,
    });

    res.status(201).json({ data: sighting });
  } catch (error) {
    next(error);
  }
};
