import { Response, NextFunction } from 'express';
import crypto from 'node:crypto';
import { supabase } from '../../db/supabase';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { logger } from '../../utils/logger';
import {
  uploadObject,
  generateThumbnailBuffer,
  createMediaPresignedPost,
  MAX_UPLOAD_BYTES,
} from '../../services/storage.service';
import { enqueueDetectJob, enqueueIngestJob } from '../../services/queue.service';
import { parseWkbPoint } from '../../utils/geo';
import { parseMediaExif } from '../../utils/exif';
import { assignRealtimeSequence } from '../../services/sequence.service';
import {
  loadProjectPrivacyContext,
  redactPointForContext,
} from '../../services/location-privacy.service';
import { isFfmpegAvailable, sanitizeMediaBuffer } from '../../services/media-sanitizer.service';
import { publishProjectEvent } from '../../services/events.service';
import { resolveEffectiveTimezone } from '../../utils/time';
import {
  assertResourceInProject,
  assertValidUuid,
  SAFE_MEDIA_EXT,
  sanitizeFilename,
  validateLatLng,
  validateMagicBytes,
} from '../../utils/security';

/**
 * POST /projects/:projectId/sightings/upload-url
 * Issues a presigned S3 POST policy scoped strictly to projects/{projectId}/staging/{uuid}{ext},
 * enforcing content-length-range <= 50 MB and exact allowed MIME types.
 */
export const requestSightingUploadUrl = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { projectId } = req.params;
    const { filename, mime_type, file_size } = req.body || {};

    if (typeof mime_type !== 'string' || !(mime_type in SAFE_MEDIA_EXT)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_FILE_TYPE',
          message: 'Invalid file type. Only JPEG, PNG, WEBP, and MP4 are allowed.',
        },
      });
    }

    if (mime_type === 'video/mp4' && !(await isFfmpegAvailable())) {
      return res.status(415).json({
        error: {
          code: 'VIDEO_SANITIZATION_UNAVAILABLE',
          message:
            'MP4 uploads are rejected because ffmpeg is unavailable to strip embedded GPS/container metadata.',
        },
      });
    }

    if (file_size !== undefined) {
      const sizeNum = Number(file_size);
      if (!Number.isFinite(sizeNum) || sizeNum <= 0 || sizeNum > MAX_UPLOAD_BYTES) {
        return res.status(400).json({
          error: {
            code: 'INVALID_FILE_SIZE',
            message: 'File size must be between 1 byte and 50 MB.',
          },
        });
      }
    }

    const safeFilename = sanitizeFilename(typeof filename === 'string' ? filename : 'upload.jpg');
    const ext = SAFE_MEDIA_EXT[mime_type];
    const key = `projects/${projectId}/staging/${crypto.randomUUID()}${ext}`;
    const post = await createMediaPresignedPost(key, mime_type, 300);

    res.json({
      data: {
        url: post.url,
        fields: post.fields,
        key,
        original_filename: safeFilename,
        mime_type,
        max_bytes: MAX_UPLOAD_BYTES,
      },
    });
  } catch (error) {
    next(error);
  }
};


/**
 * POST /projects/:projectId/sightings/confirm
 * Confirms a direct-to-S3 staged upload, creates the pending sighting record,
 * and enqueues the `ingest-media` worker step (magic-bytes check, EXIF extract,
 * GPS stripping, sha256, thumbnail, dedupe, ML enqueue).
 */
export const confirmSightingUpload = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const { projectId } = req.params;
    const {
      key,
      mime_type,
      original_filename,
      folder_id,
      camera_id,
      empty_frame_policy,
      manual_lat,
      manual_lng,
    } = req.body || {};

    const expectedPrefix = `projects/${projectId}/staging/`;
    if (
      typeof key !== 'string' ||
      !key.startsWith(expectedPrefix) ||
      key.includes('..') ||
      key.includes('\\')
    ) {
      return res.status(400).json({
        error: {
          code: 'INVALID_UPLOAD_KEY',
          message: 'Upload key is invalid or does not belong to this project staging prefix.',
        },
      });
    }

    if (typeof mime_type !== 'string' || !(mime_type in SAFE_MEDIA_EXT)) {
      return res.status(400).json({
        error: {
          code: 'INVALID_FILE_TYPE',
          message: 'Invalid file type. Only JPEG, PNG, WEBP, and MP4 are allowed.',
        },
      });
    }

    if (mime_type === 'video/mp4' && !(await isFfmpegAvailable())) {
      return res.status(415).json({
        error: {
          code: 'VIDEO_SANITIZATION_UNAVAILABLE',
          message:
            'MP4 uploads are rejected because ffmpeg is unavailable to strip embedded GPS/container metadata.',
        },
      });
    }

    if (folder_id) {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }
    if (camera_id) {
      await assertResourceInProject('cameras', camera_id, projectId, 'Camera');
    }

    let parsedManualLat: number | null = null;
    let parsedManualLng: number | null = null;
    if (manual_lat !== undefined && manual_lng !== undefined && manual_lat !== null && manual_lng !== null) {
      const check = validateLatLng(manual_lat, manual_lng);
      if ('error' in check) {
        return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: check.error } });
      }
      parsedManualLat = check.lat;
      parsedManualLng = check.lng;
    }

    const safeOriginalName = sanitizeFilename(
      typeof original_filename === 'string' && original_filename.trim()
        ? original_filename
        : key.split('/').pop() || 'upload.jpg'
    );
    const policy: 'keep' | 'discard' = empty_frame_policy === 'discard' ? 'discard' : 'keep';

    const { data: sighting, error } = await supabase
      .from('sightings')
      .insert({
        project_id: projectId,
        folder_id: folder_id || null,
        camera_id: camera_id || null,
        s3_object_key: null,
        status: 'unprocessed',
        timestamp: new Date().toISOString(),
        metadata: {
          original_filename: safeOriginalName,
          mime_type,
          empty_frame_policy: policy,
          ingest_pending: true,
        },
      })
      .select()
      .single();

    if (error) throw error;

    await enqueueIngestJob({
      sightingId: sighting.id,
      stagingObjectKey: key,
      projectId,
      mimeType: mime_type,
      originalFilename: safeOriginalName,
      emptyFramePolicy: policy,
      cameraId: camera_id || null,
      manualLat: parsedManualLat,
      manualLng: parsedManualLng,
    });

    void publishProjectEvent(projectId, {
      type: 'sighting.created',
      sightingId: sighting.id,
      status: 'unprocessed',
    });

    res.status(202).json({ data: sighting });
  } catch (error) {
    next(error);
  }
};


export const createManualSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { species_id, folder_id, camera_id, location, timestamp, notes, tags } = req.body;

    if (folder_id) {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }
    
    // Write-time location resolution (Architecture.md §3.6):
    // If a manual lat/lng is provided, use it and set location_source = 'manual'.
    // Else if a camera is linked, inherit the camera's location and set location_source = 'camera'.
    let locationPoint: string | null = null;
    let locationSource: 'manual' | 'camera' | null = null;

    if (location && location.lat !== undefined && location.lng !== undefined) {
      const coordCheck = validateLatLng(location.lat, location.lng);
      if ('error' in coordCheck) {
        return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: coordCheck.error } });
      }
      locationPoint = `POINT(${coordCheck.lng} ${coordCheck.lat})`;
      locationSource = 'manual';
    } else if (camera_id) {
      assertValidUuid(camera_id, 'camera_id');
      const { data: camera } = await supabase
        .from('cameras')
        .select('location')
        .eq('id', camera_id)
        .eq('project_id', projectId)
        .single();
      if (!camera) {
        return res.status(404).json({ error: { code: 'CAMERA_NOT_FOUND', message: 'Camera not found in this project' } });
      }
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

    const { data: sighting, error } = await supabase
      .from('sightings')
      .insert({
        project_id: projectId,
        species_id: species_id || null,
        folder_id: folder_id || null,
        camera_id: camera_id || null,
        location: locationPoint,
        location_source: locationSource,
        timestamp: timestamp || new Date().toISOString(),
        notes,
        status: 'verified' // manual field observations are verified
      })
      .select()
      .single();
      
    if (error) throw error;

    if (tags && Array.isArray(tags) && tags.length > 0) {
      const { data: validTags } = await supabase
        .from('tags')
        .select('id')
        .eq('project_id', projectId)
        .in('id', tags);
      const validTagSet = new Set((validTags || []).map(t => t.id));
      const tagInserts = tags
        .filter((tid: string) => validTagSet.has(tid))
        .map((tag_id: string) => ({ sighting_id: sighting.id, tag_id }));
      if (tagInserts.length > 0) {
        const { error: tagError } = await supabase.from('sighting_tags').insert(tagInserts);
        if (tagError) throw tagError;
      }
    }

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);
    const spForCheck = sighting.species_id
      ? (await supabase.from('species').select('id, conservation_status, is_sensitive').eq('id', sighting.species_id).maybeSingle()).data
      : null;
    const redactedCreated = redactPointForContext(sighting.location, sighting.camera_id, spForCheck, privacyCtx);
    void publishProjectEvent(projectId, {
      type: 'sighting.created',
      sightingId: sighting.id,
      status: sighting.status,
    });
    res.status(201).json({
      data: {
        ...sighting,
        location: redactedCreated.location,
        is_obfuscated: redactedCreated.isObfuscated,
      },
    });
  } catch (error) {
    next(error);
  }
};


// Copy a sighting (new DB record pointing to same S3 key ΓÇö no storage duplication)
export const copySighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const { folder_id } = req.body;

    if (folder_id) {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }

    const { data: source, error: fetchError } = await supabase
      .from('sightings')
      .select('*')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (fetchError || !source) {
      return res.status(404).json({ error: { message: 'Source sighting not found' } });
    }

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { id, created_at, updated_at, ...rest } = source;
    const { data: copy, error: copyError } = await supabase
      .from('sightings')
      .insert({
        ...rest,
        folder_id: folder_id || source.folder_id,
        notes: source.notes ? `[Copy] ${source.notes}` : '[Copy]',
        // Inherits status, species_id, metadata, timestamp directly from ...rest
      })
      .select()
      .single();

    if (copyError) throw copyError;
    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);
    const spForCheck = copy.species_id
      ? (await supabase.from('species').select('id, conservation_status, is_sensitive').eq('id', copy.species_id).maybeSingle()).data
      : null;
    const redactedCopy = redactPointForContext(copy.location, copy.camera_id, spForCheck, privacyCtx);
    res.status(201).json({
      data: {
        ...copy,
        location: redactedCopy.location,
        is_obfuscated: redactedCopy.isObfuscated,
      },
    });
  } catch (error) {
    next(error);
  }
};

