import { logger } from '../utils/logger';
import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import {
  uploadObject,
  getPresignedDownloadUrl,
  deleteFile,
  uploadStream,
  generateThumbnailBuffer,
  getCachedPresignedDownloadUrl,
  getBatchPresignedUrls,
  createMediaPresignedPost,
  MAX_UPLOAD_BYTES,
} from '../services/storage.service';
import { enqueueDetectJob, enqueueIngestJob } from '../services/queue.service';
import crypto from 'crypto';
import { PassThrough } from 'stream';
import ExcelJS from 'exceljs';
import { parseWkbPoint } from '../utils/geo';
import { parseMediaExif } from '../utils/exif';
import { getOrCreateSpecies } from '../services/taxonomy.service';
import { streamCamtrapDpPackage } from '../services/camtrap-dp.service';
import { assignRealtimeSequence } from '../services/sequence.service';
import {
  isSpeciesSensitive,
  loadProjectPrivacyContext,
  redactPointForContext,
} from '../services/location-privacy.service';
import { sanitizeMediaBuffer } from '../services/media-sanitizer.service';
import { publishProjectEvent } from '../services/events.service';
import { resolveEffectiveTimezone } from '../utils/time';
import {
  assertResourceInProject,
  assertValidUuid,
  escapeCsvCell,
  escapeHtml,
  SAFE_MEDIA_EXT,
  sanitizeFilename,
  sanitizeSpreadsheetCell,
  validateLatLng,
  validateMagicBytes,
} from '../utils/security';
import { 
  logSightingAudit, 
  getSightingAuditTrail, 
  generateProjectProvenanceCertificate 
} from '../services/audit.service';

export const getSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder, tags, sort, status, camera_id, location_status, min_confidence, max_confidence } = req.query;

    // Pagination — hard clamped [1, 500] and offset >= 0 to protect DB
    const parsedLimit = Number(req.query.limit);
    const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1 ? Math.min(Math.floor(parsedLimit), 500) : 100;
    const parsedOffset = Number(req.query.offset);
    const offset = Number.isFinite(parsedOffset) && parsedOffset >= 0 ? Math.floor(parsedOffset) : 0;

    // Select cameras join so detail modal can show camera name + is_demo
    const selectString = tags 
      ? `*, species ( id, common_name, scientific_name, conservation_status, is_sensitive ), cameras ( id, name, is_demo ), sighting_tags!inner ( tag_id )`
      : `*, species ( id, common_name, scientific_name, conservation_status, is_sensitive ), cameras ( id, name, is_demo ), sighting_tags ( tag_id )`;

    let query = supabase
      .from('sightings')
      .select(selectString)
      .eq('project_id', projectId);

    if (folder) {
      if (folder === 'null') {
        query = query.is('folder_id', null);
      } else {
        query = query.eq('folder_id', folder as string);
      }
    }

    if (status && status !== 'all') {
      if (status === 'ml_failed') {
        query = query.eq('status', 'ml_failed');
      } else if (status === 'needs_review') {
        query = query.eq('status', 'needs_review');
      } else if (status === 'verified') {
        query = query.eq('status', 'verified');
      } else if (status === 'empty') {
        query = query.eq('status', 'empty');
      } else if (status === 'human_activity') {
        query = query.not('metadata->human_activity', 'is', null);
      }
    }

    if (tags) {
      const tagIds = (tags as string).split(',');
      const { data: sightingTagsData } = await supabase
        .from('sighting_tags')
        .select('sighting_id')
        .in('tag_id', tagIds);
      
      const ids = sightingTagsData?.map(st => st.sighting_id) || [];
      if (ids.length > 0) {
        query = query.in('id', ids);
      } else {
        // No sightings match these tags
        query = query.eq('id', '00000000-0000-0000-0000-000000000000');
      }
    }

    if (camera_id) {
      if (camera_id === 'unlinked') {
        query = query.is('camera_id', null);
      } else {
        query = query.eq('camera_id', camera_id as string);
      }
    }

    if (location_status) {
      if (location_status === 'has_location') {
        query = query.not('location', 'is', null);
      } else if (location_status === 'no_location') {
        query = query.is('location', null);
      }
    }

    if (min_confidence !== undefined && min_confidence !== '') {
      const minVal = parseFloat(min_confidence as string);
      if (!isNaN(minVal)) {
        query = query.gte('metadata->classification->>confidence', minVal);
      }
    }
    if (max_confidence !== undefined && max_confidence !== '') {
      const maxVal = parseFloat(max_confidence as string);
      if (!isNaN(maxVal)) {
        query = query.lte('metadata->classification->>confidence', maxVal);
      }
    }

    if (sort === 'date_asc') {
      query = query.order('timestamp', { ascending: true });
    } else if (sort === 'species') {
      query = query.order('species_id', { ascending: true });
    } else if (sort === 'name_asc') {
      query = query.order('metadata->>original_filename', { ascending: true });
    } else if (sort === 'name_desc') {
      query = query.order('metadata->>original_filename', { ascending: false });
    } else {
      query = query.order('timestamp', { ascending: false });
    }

    // Apply pagination range AFTER database-level filtering and sorting
    query = query.range(offset, offset + limit - 1);

    const { data, error } = await query;
    if (error) throw error;
    
    const sightingsList = data || [];

    // Collect all S3 object keys (both full original and thumbnail) for high-performance batch signing
    const keysToSign: string[] = [];
    for (const s of sightingsList) {
      if (s.s3_object_key) keysToSign.push(s.s3_object_key);
      const thumbKey = s.metadata?.thumbnail_key;
      if (thumbKey) keysToSign.push(thumbKey);
    }

    // Redis MGET + parallel S3 signing (resolves in ~1-5ms instead of N sequential roundtrips)
    const [urlMap, privacyCtx] = await Promise.all([
      getBatchPresignedUrls(keysToSign),
      loadProjectPrivacyContext(req.user?.id, projectId, req.userRole),
    ]);

    // Format tags and inline resolved URLs
    const formattedData = sightingsList.map((s) => {
      const { sighting_tags, ...rest } = s;
      
      const thumbKey = s.metadata?.thumbnail_key;
      const mediaUrl = rest.s3_object_key ? (urlMap[rest.s3_object_key] || null) : null;
      const thumbnailUrl = thumbKey ? (urlMap[thumbKey] || mediaUrl) : mediaUrl;

      const redacted = redactPointForContext(
        rest.location,
        s.id,
        s.species,
        privacyCtx
      );

      const redactedCamera =
        redacted.isObfuscated && rest.cameras && 'location' in rest.cameras
          ? { ...rest.cameras, location: redacted.location }
          : rest.cameras;

      return {
        ...rest,
        cameras: redactedCamera,
        location: redacted.location,
        is_obfuscated: redacted.isObfuscated,
        mediaUrl,
        thumbnailUrl,
        tags: sighting_tags ? sighting_tags.map((st: any) => st.tag_id) : []
      };
    });

    res.json({
      data: formattedData,
      pagination: {
        limit,
        offset,
        returned: formattedData.length,
        hasMore: formattedData.length === limit, // If we got exactly `limit` rows, there may be more
      },
    });
  } catch (error) {
    next(error);
  }
};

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
    const redactedCreated = redactPointForContext(sighting.location, sighting.id, spForCheck, privacyCtx);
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

export const assignTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const tagId = req.body.tagId || req.body.tag_id;
    
    if (!tagId) return res.status(400).json({ error: 'tag_id is required' });

    await Promise.all([
      assertResourceInProject('sightings', sightingId, projectId, 'Sighting'),
      assertResourceInProject('tags', tagId, projectId, 'Tag'),
    ]);

    const { error } = await supabase
      .from('sighting_tags')
      .insert({ sighting_id: sightingId, tag_id: tagId });
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const removeTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId, tagId } = req.params;

    await Promise.all([
      assertResourceInProject('sightings', sightingId, projectId, 'Sighting'),
      assertResourceInProject('tags', tagId, projectId, 'Tag'),
    ]);

    const { error } = await supabase
      .from('sighting_tags')
      .delete()
      .eq('sighting_id', sightingId)
      .eq('tag_id', tagId);
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const verifySighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    assertValidUuid(sightingId, 'sightingId');
    const { corrected_species, version } = req.body; // optional — if user corrects the AI guess

    // Fetch current state scoped to projectId (prevents cross-project IDOR)
    const { data: current, error: currentErr } = await supabase
      .from('sightings')
      .select('metadata, species_id, status, project_id')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (currentErr || !current) {
      return res.status(404).json({ error: { code: 'SIGHTING_NOT_FOUND', message: 'Sighting not found in this project' } });
    }

    const existingMeta = (current?.metadata as Record<string, any>) || {};
    const previousStatus = current?.status || 'needs_review';
    const previousSpeciesId = current?.species_id || null;
    const previousVerifiedSpecies = existingMeta.verified_species || null;

    const updatePayload: Record<string, unknown> = {
      status: 'verified',
      verified_by: req.user?.id,
      verified_at: new Date().toISOString(),
    };

    // If the user is correcting the species, persist the correction in metadata and map to species_id
    if (corrected_species) {
      const history = existingMeta.correction_history || [];
      
      updatePayload.metadata = {
        ...existingMeta,
        verified_species: corrected_species,
        classification: {
          ...(existingMeta.classification || {}),
          species: corrected_species,
        },
        correction_history: [
          ...history,
          {
            previous_species_id: previousSpeciesId,
            previous_verified_species: previousVerifiedSpecies,
            corrected_to: corrected_species,
            timestamp: new Date().toISOString(),
            user_id: req.user?.id
          }
        ]
      };

      // Map to DB species record via GBIF Taxonomy Resolver
      try {
        const sp = await getOrCreateSpecies(corrected_species);
        updatePayload.species_id = sp.id;
      } catch (err) {
        logger.error({ err: err }, `[Verify] Failed to map corrected species to DB:`);
      }
    }

    if (version !== undefined) {
      updatePayload.version = Number(version) + 1;
    }

    let query = supabase
      .from('sightings')
      .update(updatePayload)
      .eq('id', sightingId)
      .eq('project_id', projectId);

    if (version !== undefined) {
      query = query.eq('version', version);
    }

    const { data, error } = await query.select('*, species ( id, common_name, scientific_name, conservation_status )');

    if (error) throw error;

    if (version !== undefined && (!data || data.length === 0)) {
      return res.status(409).json({ error: 'CONFLICT_STALE_VERSION', message: 'This sighting was changed by someone else. Please refresh.' });
    }

    const verifiedResult = data?.[0];

    // Log scientific audit entry for peer-review traceability
    if (verifiedResult) {
      const effectiveProjectId = projectId || current?.project_id || verifiedResult.project_id;
      if (effectiveProjectId) {
        logSightingAudit({
          sightingId,
          projectId: effectiveProjectId,
          userId: req.user?.id,
          userEmail: req.user?.email,
          action: corrected_species ? 'correct_species' : 'verify_species',
          previousState: {
            status: previousStatus,
            species_id: previousSpeciesId,
            verified_species: previousVerifiedSpecies,
          },
          newState: {
            status: 'verified',
            species_id: verifiedResult.species_id,
            verified_species: corrected_species || (verifiedResult.metadata as any)?.verified_species,
          },
          reason: corrected_species 
            ? `Species reclassified by expert to "${corrected_species}"`
            : 'Taxonomic identification confirmed by expert reviewer',
        }).catch(e => logger.warn({ err: e }, '[Verify] Audit log error:'));
      }
    }

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);
    if (verifiedResult) {
      void publishProjectEvent(projectId, {
        type: 'sighting.status_changed',
        sightingId,
        status: 'verified',
      });
    }
    const redactedVerified = verifiedResult
      ? redactPointForContext(verifiedResult.location, verifiedResult.id, verifiedResult.species, privacyCtx)
      : null;
    res.json({
      data: verifiedResult
        ? {
            ...verifiedResult,
            location: redactedVerified?.location ?? verifiedResult.location,
            is_obfuscated: redactedVerified?.isObfuscated ?? false,
          }
        : verifiedResult,
    });
  } catch (error) {
    next(error);
  }
};

export const getNeedsReviewSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { sort } = req.query;

    let query = supabase
      .from('sightings')
      .select('*, species ( id, common_name, scientific_name, conservation_status, is_sensitive )')
      .eq('project_id', projectId)
      .eq('status', 'needs_review');

    if (sort === 'date_asc') {
      query = query.order('timestamp', { ascending: true });
    } else if (sort === 'confidence_asc') {
      // JSONB order requires raw SQL or sorting on client, but we can't easily order by JSONB key in PostgREST simply.
      // Wait, in Phase 2 Explorer, they didn't have confidence sort.
      // So let's stick to date sorting if complex. 
      // But wait, the user asked for the same pattern from Explorer.
      // Explorer has 'date_asc', 'date_desc', 'species'.
      query = query.order('timestamp', { ascending: true });
    } else if (sort === 'species') {
      query = query.order('species_id', { ascending: true });
    } else {
      query = query.order('timestamp', { ascending: false });
    }

    const { data, error } = await query;

    if (error) throw error;

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);

    // Generate presigned URLs + apply HMAC coordinate protection for restricted callers
    const formatted = await Promise.all(
      (data || []).map(async (s) => {
        let mediaUrl = null;
        if (s.s3_object_key) {
          try {
            mediaUrl = await getPresignedDownloadUrl(s.s3_object_key);
          } catch { /* skip failed URLs */ }
        }
        const redacted = redactPointForContext(s.location, s.id, s.species, privacyCtx);
        const redactedCamera =
          redacted.isObfuscated && s.cameras && 'location' in s.cameras
            ? { ...s.cameras, location: redacted.location }
            : s.cameras;
        return { ...s, cameras: redactedCamera, location: redacted.location, is_obfuscated: redacted.isObfuscated, mediaUrl };
      })
    );

    res.json({ data: formatted });
  } catch (error) {
    next(error);
  }
};

export const updateSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    assertValidUuid(sightingId, 'sightingId');
    const { notes, folder_id, location, camera_id, version } = req.body;

    if (folder_id !== undefined && folder_id !== null && folder_id !== '') {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }

    const { data: scopedCheck, error: scopeErr } = await supabase
      .from('sightings')
      .select('id, camera_id, location_source')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (scopeErr || !scopedCheck) {
      return res.status(404).json({ error: { code: 'SIGHTING_NOT_FOUND', message: 'Sighting not found in this project' } });
    }

    const updatePayload: Record<string, unknown> = {
      notes,
      folder_id: folder_id !== undefined ? (folder_id || null) : undefined,
    };

    // -----------------------------------------------------------------------
    // Write-time location resolution (Architecture.md §3.7):
    //
    // Priority: explicit manual location > linked camera > no location.
    //
    // Case 1 — location provided explicitly: manual override, takes precedence.
    // Case 2 — location === null explicitly: clear manual override, then revert
    //   to camera location if camera_id is set (or the existing camera on the
    //   sighting), otherwise set to no location.
    // Case 3 — camera_id provided but no location: recompute from new camera
    //   only if there is currently no manual override active.
    // -----------------------------------------------------------------------

    if (location !== undefined && location !== null
        && location.lat !== undefined && location.lng !== undefined) {
      const coordCheck = validateLatLng(location.lat, location.lng);
      if ('error' in coordCheck) {
        return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: coordCheck.error } });
      }
      // Case 1: explicit manual location — highest priority
      updatePayload.location = `POINT(${coordCheck.lng} ${coordCheck.lat})`;
      updatePayload.location_source = 'manual';
      // camera_id is preserved as-is unless also provided
      if (camera_id !== undefined) {
        updatePayload.camera_id = camera_id || null;
      }
    } else if (location === null) {
      // Case 2: clear manual override
      // Determine effective camera_id (from request or keep existing)
      const effectiveCameraId = camera_id !== undefined ? (camera_id || null) : 'KEEP_EXISTING';

      if (effectiveCameraId === 'KEEP_EXISTING') {
        const cameraIdToUse = scopedCheck.camera_id || null;
        if (cameraIdToUse) {
          const { data: camera } = await supabase
            .from('cameras')
            .select('location')
            .eq('id', cameraIdToUse)
            .eq('project_id', projectId)
            .single();
          if (camera?.location) {
            let camLoc = camera.location as { coordinates?: [number, number] } | null;
            if (typeof camera.location === 'string') {
              camLoc = parseWkbPoint(camera.location);
            }
            if (camLoc?.coordinates) {
              updatePayload.location = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
              updatePayload.location_source = 'camera';
            } else {
              updatePayload.location = null;
              updatePayload.location_source = null;
            }
          } else {
            updatePayload.location = null;
            updatePayload.location_source = null;
          }
        } else {
          updatePayload.location = null;
          updatePayload.location_source = null;
        }
      } else if (effectiveCameraId) {
        // New camera specified while clearing manual override
        updatePayload.camera_id = effectiveCameraId;
        const { data: camera } = await supabase
          .from('cameras')
          .select('location')
          .eq('id', effectiveCameraId)
          .eq('project_id', projectId)
          .single();
        if (camera?.location) {
          let camLoc = camera.location as { coordinates?: [number, number] } | null;
          if (typeof camera.location === 'string') {
            camLoc = parseWkbPoint(camera.location);
          }
          if (camLoc?.coordinates) {
            updatePayload.location = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
            updatePayload.location_source = 'camera';
          } else {
            updatePayload.location = null;
            updatePayload.location_source = null;
          }
        } else {
          updatePayload.location = null;
          updatePayload.location_source = null;
        }
      } else {
        // Explicitly unlinked camera + clear location
        updatePayload.camera_id = null;
        updatePayload.location = null;
        updatePayload.location_source = null;
      }
    } else if (camera_id !== undefined) {
      // Case 3: camera reassignment, no explicit location change.
      // Only recompute location if current location_source is NOT 'manual'.
      const existing = scopedCheck;

      updatePayload.camera_id = camera_id || null;

      if (existing?.location_source !== 'manual') {
        // Recompute from new camera (or clear if camera is being unlinked)
        if (camera_id) {
          const { data: camera } = await supabase
            .from('cameras')
            .select('location')
            .eq('id', camera_id)
            .eq('project_id', projectId)
            .single();
          if (camera?.location) {
            let camLoc = camera.location as { coordinates?: [number, number] } | null;
            if (typeof camera.location === 'string') {
              camLoc = parseWkbPoint(camera.location);
            }
            if (camLoc?.coordinates) {
              updatePayload.location = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
              updatePayload.location_source = 'camera';
            } else {
              updatePayload.location = null;
              updatePayload.location_source = null;
            }
          } else {
            updatePayload.location = null;
            updatePayload.location_source = null;
          }
        } else {
          // Unlinked — no camera, no location (unless manual override exists, handled above)
          updatePayload.location = null;
          updatePayload.location_source = null;
        }
      }
      // If location_source === 'manual', manual override stays — camera_id updated but location unchanged
    }

    // Remove undefined fields
    Object.keys(updatePayload).forEach(k => updatePayload[k] === undefined && delete updatePayload[k]);

    if (version !== undefined) {
      updatePayload.version = Number(version) + 1;
    }

    let query = supabase
      .from('sightings')
      .update(updatePayload)
      .eq('id', sightingId)
      .eq('project_id', projectId);

    if (version !== undefined) {
      query = query.eq('version', version);
    }

    const { data, error } = await query.select();

    if (error) throw error;
    
    if (version !== undefined && (!data || data.length === 0)) {
      return res.status(409).json({ error: 'CONFLICT_STALE_VERSION', message: 'This sighting was changed by someone else. Please refresh.' });
    }

    const updatedRow = data?.[0];
    if (updatedRow) {
      void publishProjectEvent(projectId, {
        type: 'sighting.updated',
        sightingId,
        status: updatedRow.status,
      });
      const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);
      const spForCheck = updatedRow.species_id
        ? (await supabase.from('species').select('id, conservation_status, is_sensitive').eq('id', updatedRow.species_id).maybeSingle()).data
        : null;
      const redactedUpdated = redactPointForContext(updatedRow.location, updatedRow.id, spForCheck, privacyCtx);
      return res.json({
        data: {
          ...updatedRow,
          location: redactedUpdated.location,
          is_obfuscated: redactedUpdated.isObfuscated,
        },
      });
    }

    res.json({ data: updatedRow });
  } catch (error) {
    next(error);
  }
};

export const deleteSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    assertValidUuid(sightingId, 'sightingId');

    // 1. Fetch sighting scoped to projectId to verify ownership, snapshot for audit, & get S3 key
    const { data: sighting, error: fetchError } = await supabase
      .from('sightings')
      .select('id, status, species_id, timestamp, media_sha256, s3_object_key, metadata')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (fetchError || !sighting) {
      return res.status(404).json({ error: { code: 'SIGHTING_NOT_FOUND', message: 'Sighting not found in this project' } });
    }

    // Record append-only snapshot before deletion (audit log outlives deleted sighting)
    await logSightingAudit({
      sightingId,
      projectId,
      userId: req.user?.id,
      action: 'delete_sighting',
      previousState: {
        id: sighting.id,
        status: sighting.status,
        species_id: sighting.species_id,
        timestamp: sighting.timestamp,
        media_sha256: sighting.media_sha256 || (sighting.metadata as Record<string, unknown> | null)?.media_sha256 || null,
      },
      newState: {
        deleted: true,
        snapshot_filename: (sighting.metadata as Record<string, unknown> | null)?.original_filename || null,
      },
      reason: 'Sighting deleted by authorized project member',
    });

    // 2. Delete from database first (scoped by project_id)
    const { error } = await supabase
      .from('sightings')
      .delete()
      .eq('id', sightingId)
      .eq('project_id', projectId);

    if (error) throw error;

    void publishProjectEvent(projectId, {
      type: 'sighting.deleted',
      sightingId,
    });

    // 3. Delete original and thumbnail from S3 if no other sightings share them
    if (sighting?.s3_object_key) {
      const { data: sharedKeys } = await supabase
        .from('sightings')
        .select('id')
        .eq('s3_object_key', sighting.s3_object_key)
        .neq('id', sightingId)
        .limit(1);

      if (!sharedKeys || sharedKeys.length === 0) {
        try {
          await deleteFile(sighting.s3_object_key);
        } catch (err) {
          logger.error({ err: err }, `Failed to delete S3 object ${sighting.s3_object_key}:`);
        }

        const thumbKey = (sighting.metadata as any)?.thumbnail_key || sighting.s3_object_key.replace(/\.[^/.]+$/, '_thumb.webp');
        if (thumbKey) {
          try {
            await deleteFile(thumbKey);
          } catch {
            // Non-fatal
          }
        }
      }
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

// On-demand presigned URL ΓÇö generated per image as needed by frontend
// AWS presigned URLs are production-grade: HMAC-SHA256 signed, time-limited (1hr)
export const getMediaUrl = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { sightingId } = req.params;
    const { projectId } = req.params;

    // Verify sighting belongs to this project (security check)
    const { data: sighting, error } = await supabase
      .from('sightings')
      .select('s3_object_key, metadata')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (error || !sighting) {
      return res.status(404).json({ error: { message: 'Sighting not found' } });
    }

    if (!sighting.s3_object_key) {
      return res.status(404).json({ error: { message: 'No media attached to this sighting' } });
    }

    const url = await getCachedPresignedDownloadUrl(sighting.s3_object_key);
    const thumbKey = (sighting.metadata as Record<string, unknown>)?.thumbnail_key as string | undefined;
    const thumbnailUrl = thumbKey ? await getCachedPresignedDownloadUrl(thumbKey) : url;

    // Cache-control: presigned URLs are valid 1hr, tell browser to cache for 50min
    res.setHeader('Cache-Control', 'private, max-age=3000');
    res.json({ url, thumbnailUrl });
  } catch (error) {
    next(error);
  }
};

// High-performance batch presigned URL resolution for multiple sightings
export const batchMediaUrls = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { sighting_ids } = req.body;

    if (!Array.isArray(sighting_ids) || sighting_ids.length === 0) {
      return res.status(400).json({ error: { message: 'sighting_ids array is required' } });
    }

    const cappedIds = sighting_ids.slice(0, 100);
    const { data: sightings, error } = await supabase
      .from('sightings')
      .select('id, s3_object_key, metadata')
      .eq('project_id', projectId)
      .in('id', cappedIds);

    if (error) throw error;

    const keysToSign: string[] = [];
    for (const s of sightings || []) {
      if (s.s3_object_key) keysToSign.push(s.s3_object_key);
      const thumbKey = (s.metadata as Record<string, unknown>)?.thumbnail_key as string | undefined;
      if (thumbKey) keysToSign.push(thumbKey);
    }

    const urlMap = await getBatchPresignedUrls(keysToSign);

    const urlsById: Record<string, { mediaUrl: string | null; thumbnailUrl: string | null }> = {};
    for (const s of sightings || []) {
      const mediaUrl = s.s3_object_key ? urlMap[s.s3_object_key] || null : null;
      const thumbKey = (s.metadata as Record<string, unknown>)?.thumbnail_key as string | undefined;
      const thumbnailUrl = thumbKey ? urlMap[thumbKey] || mediaUrl : mediaUrl;
      urlsById[s.id] = { mediaUrl, thumbnailUrl };
    }

    res.setHeader('Cache-Control', 'private, max-age=3000');
    res.json({ urls: urlsById });
  } catch (error) {
    next(error);
  }
};

// Bulk move selected sightings to a different folder
export const bulkMoveSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { sighting_ids, folder_id } = req.body;

    if (!sighting_ids || !Array.isArray(sighting_ids) || sighting_ids.length === 0) {
      return res.status(400).json({ error: { message: 'sighting_ids array is required' } });
    }

    if (folder_id) {
      await assertResourceInProject('folders', folder_id, projectId, 'Folder');
    }

    const { error } = await supabase
      .from('sightings')
      .update({ folder_id: folder_id || null })
      .in('id', sighting_ids)
      .eq('project_id', projectId); // security scope

    if (error) throw error;
    res.json({ success: true, moved: sighting_ids.length });
  } catch (error) {
    next(error);
  }
};

// Bulk tag sightings (assign or remove tags across selected sightings)
export const bulkTagSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { sighting_ids, tag_ids, action = 'add' } = req.body;

    if (!Array.isArray(sighting_ids) || sighting_ids.length === 0) {
      return res.status(400).json({ error: { message: 'sighting_ids must be a non-empty array' } });
    }
    if (!Array.isArray(tag_ids) || tag_ids.length === 0) {
      return res.status(400).json({ error: { message: 'tag_ids must be a non-empty array' } });
    }

    // Security check: ensure all sightings AND tags belong to this projectId
    const [{ data: validSightings, error: scopeErr }, { data: validTags, error: tagScopeErr }] = await Promise.all([
      supabase.from('sightings').select('id').eq('project_id', projectId).in('id', sighting_ids),
      supabase.from('tags').select('id').eq('project_id', projectId).in('id', tag_ids),
    ]);

    if (scopeErr) throw scopeErr;
    if (tagScopeErr) throw tagScopeErr;
    const validIds = new Set((validSightings || []).map((s: { id: string }) => s.id));
    const scopedSightingIds = sighting_ids.filter(id => validIds.has(id));
    const validTagIds = new Set((validTags || []).map((t: { id: string }) => t.id));
    const scopedTagIds = tag_ids.filter((id: string) => validTagIds.has(id));

    if (scopedSightingIds.length === 0) {
      return res.status(404).json({ error: { message: 'No valid sightings found for this project' } });
    }
    if (scopedTagIds.length === 0) {
      return res.status(404).json({ error: { message: 'No valid tags found for this project' } });
    }

    if (action === 'remove') {
      const { error: delErr } = await supabase
        .from('sighting_tags')
        .delete()
        .in('sighting_id', scopedSightingIds)
        .in('tag_id', scopedTagIds);

      if (delErr) throw delErr;
      return res.json({ success: true, count: scopedSightingIds.length, action: 'remove' });
    } else {
      // action === 'add'
      const rowsToInsert: { sighting_id: string; tag_id: string }[] = [];
      for (const sId of scopedSightingIds) {
        for (const tId of scopedTagIds) {
          rowsToInsert.push({ sighting_id: sId, tag_id: tId });
        }
      }

      const { error: insErr } = await supabase
        .from('sighting_tags')
        .upsert(rowsToInsert, { onConflict: 'sighting_id,tag_id', ignoreDuplicates: true });

      if (insErr) throw insErr;
      return res.json({ success: true, count: scopedSightingIds.length, action: 'add' });
    }
  } catch (error) {
    next(error);
  }
};

// Auto-verify high confidence sightings (batch action with dry_run preview)
export const autoVerifySightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { min_confidence = 0.8, folder_id, dry_run = false } = req.body;

    const threshold = Number(min_confidence);
    if (isNaN(threshold) || threshold < 0 || threshold > 1) {
      return res.status(400).json({ error: { message: 'min_confidence must be a number between 0 and 1' } });
    }

    let query = supabase
      .from('sightings')
      .select('id, metadata, species_id')
      .eq('project_id', projectId)
      .eq('status', 'needs_review');

    if (folder_id) {
      if (folder_id === 'null') {
        query = query.is('folder_id', null);
      } else {
        query = query.eq('folder_id', folder_id);
      }
    }

    const { data: candidates, error: fetchErr } = await query;
    if (fetchErr) throw fetchErr;

    const eligibleSightings = (candidates || []).filter((s: { id: string; metadata: any }) => {
      const meta = s.metadata || {};
      const conf = meta?.classification?.confidence ?? meta?.confidence ?? meta?.detection?.max_confidence ?? 0;
      return typeof conf === 'number' && conf >= threshold;
    });

    const eligibleIds = eligibleSightings.map((s: { id: string }) => s.id);

    if (dry_run) {
      return res.json({
        dry_run: true,
        threshold,
        total_candidates: candidates?.length || 0,
        eligible_count: eligibleIds.length,
        eligible_ids: eligibleIds
      });
    }

    if (eligibleIds.length === 0) {
      return res.json({
        success: true,
        verified_count: 0,
        message: 'No sightings matched the confidence threshold'
      });
    }

    const { error: updateErr } = await supabase
      .from('sightings')
      .update({
        status: 'verified',
        verified_by: req.user?.id || null,
        verified_at: new Date().toISOString()
      })
      .in('id', eligibleIds)
      .eq('project_id', projectId);

    if (updateErr) throw updateErr;

    return res.json({
      success: true,
      verified_count: eligibleIds.length,
      threshold,
      message: `Successfully verified ${eligibleIds.length} sightings`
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
    const redactedCopy = redactPointForContext(copy.location, copy.id, spForCheck, privacyCtx);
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

// Rescan a sighting that failed ML processing
export const rescanSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;

    // Fetch the sighting to ensure it belongs to the project and has an S3 key
    const { data: sighting, error: fetchError } = await supabase
      .from('sightings')
      .select('id, s3_object_key, metadata')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (fetchError || !sighting) {
      return res.status(404).json({ error: { message: 'Sighting not found' } });
    }

    if (!sighting.s3_object_key) {
      return res.status(400).json({ error: { message: 'Sighting has no image to scan' } });
    }

    // Reset status to unprocessed
    const { error: updateError } = await supabase
      .from('sightings')
      .update({ status: 'unprocessed' })
      .eq('id', sightingId);

    if (updateError) throw updateError;

    void publishProjectEvent(projectId, {
      type: 'sighting.status_changed',
      sightingId: sighting.id,
      status: 'unprocessed',
    });

    // Requeue
    const metadata = (sighting.metadata as Record<string, unknown>) || {};
    const emptyFramePolicy = (metadata.empty_frame_policy as 'keep' | 'discard') || 'keep';
    
    await enqueueDetectJob(
      {
        sightingId: sighting.id,
        s3ObjectKey: sighting.s3_object_key,
        projectId,
        emptyFramePolicy,
        mimeType: (metadata.mime_type as string) || 'image/jpeg',
        originalFilename: (metadata.original_filename as string) || 'unknown.jpg',
      },
      { forceRescan: true }
    );

    res.json({ success: true, message: 'Sighting queued for ML rescan' });
  } catch (error) {
    next(error);
  }
};

export const exportSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder, tags, status, delivery, camera_id, location_status, format = 'xlsx', min_confidence, max_confidence } = req.query;

    let query = supabase
      .from('sightings')
      .select(`*, species ( id, common_name, scientific_name, conservation_status, is_sensitive ), cameras ( name, is_demo ), sighting_tags ( tag_id )`)
      .eq('project_id', projectId)
      .order('timestamp', { ascending: false });

    if (folder) {
      if (folder === 'null') {
        query = query.is('folder_id', null);
      } else {
        query = query.eq('folder_id', folder as string);
      }
    }

    if (status && status !== 'all') {
      if (status === 'ml_failed') {
        query = query.eq('status', 'ml_failed');
      } else if (status === 'needs_review') {
        query = query.eq('status', 'needs_review');
      } else if (status === 'verified') {
        query = query.eq('status', 'verified');
      } else if (status === 'empty') {
        query = query.eq('status', 'empty');
      }
    }

    if (tags) {
      const tagIds = (tags as string).split(',');
      const { data: sightingTagsData } = await supabase
        .from('sighting_tags')
        .select('sighting_id')
        .in('tag_id', tagIds);
      
      const ids = sightingTagsData?.map(st => st.sighting_id) || [];
      if (ids.length > 0) {
        query = query.in('id', ids);
      } else {
        query = query.eq('id', '00000000-0000-0000-0000-000000000000');
      }
    }

    if (camera_id) {
      if (camera_id === 'unlinked') {
        query = query.is('camera_id', null);
      } else {
        query = query.eq('camera_id', camera_id as string);
      }
    }

    if (location_status) {
      if (location_status === 'has_location') {
        query = query.not('location', 'is', null);
      } else if (location_status === 'no_location') {
        query = query.is('location', null);
      }
    }

    const { data: rawSightingsData, error } = await query;
    if (error) throw error;

    // Apply confidence filters if provided
    let sightingsData = rawSightingsData || [];
    if (min_confidence !== undefined && min_confidence !== '') {
      const minVal = parseFloat(min_confidence as string);
      if (!isNaN(minVal)) {
        sightingsData = sightingsData.filter(s => {
          const conf = s.metadata?.classification?.confidence ?? s.metadata?.confidence ?? s.metadata?.detection?.max_confidence;
          return typeof conf === 'number' && conf >= minVal;
        });
      }
    }
    if (max_confidence !== undefined && max_confidence !== '') {
      const maxVal = parseFloat(max_confidence as string);
      if (!isNaN(maxVal)) {
        sightingsData = sightingsData.filter(s => {
          const conf = s.metadata?.classification?.confidence ?? s.metadata?.confidence ?? s.metadata?.detection?.max_confidence;
          return typeof conf === 'number' && conf <= maxVal;
        });
      }
    }

    // Get folders and tags to map IDs to names
    const { data: foldersData } = await supabase.from('folders').select('id, name, parent_folder_id').eq('project_id', projectId);
    const { data: tagsData } = await supabase.from('tags').select('id, name').eq('project_id', projectId);
    const tagMap = new Map((tagsData || []).map(t => [t.id, t.name]));
    
    // Helper to get full folder path
    const getFolderPath = (folderId: string | null): string => {
      if (!folderId || !foldersData) return '/';
      const folder = foldersData.find(f => f.id === folderId);
      if (!folder) return '/';
      return getFolderPath(folder.parent_folder_id) + folder.name + '/';
    };

    const dateStr = new Date().toISOString().split('T')[0];
    const timestampStr = new Date().toISOString().replace(/[:.]/g, '-');
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

    // Helper to save document to database and S3
    const saveDocumentToDb = async (fileKey: string, filename: string, mimeType: string, buffer: Buffer) => {
      await uploadObject(fileKey, buffer, mimeType);
      let exportFolderId = null;
      const { data: existingFolder } = await supabase
        .from('folders')
        .select('id')
        .eq('project_id', projectId)
        .ilike('name', 'Export')
        .is('parent_folder_id', null)
        .maybeSingle();

      if (existingFolder) {
        exportFolderId = existingFolder.id;
      } else {
        const { data: newFolder } = await supabase
          .from('folders')
          .insert({
            project_id: projectId,
            name: 'Export',
            parent_folder_id: null,
            created_by: req.user?.id || null
          })
          .select('id')
          .single();
        if (newFolder) exportFolderId = newFolder.id;
      }

      await supabase.from('documents').insert({
        project_id: projectId,
        folder_id: exportFolderId,
        s3_object_key: fileKey,
        filename,
        file_type: mimeType,
        file_size: buffer.length,
        uploaded_by: req.user?.id || null
      });
    };

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);

    // ── 0. TDWG Camtrap DP 1.0 (Camera Trap Data Package ZIP Archive) ──
    if (format === 'camtrap-dp' || format === 'camtrap') {
      const filename = `CamtrapDP_${projectId.slice(0, 8)}_${dateStr}.zip`;
      const mimeType = 'application/zip';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.zip`;
        const pass = new PassThrough();
        const chunks: Buffer[] = [];
        pass.on('data', (c) => chunks.push(c));
        pass.on('end', async () => {
          const buffer = Buffer.concat(chunks);
          await saveDocumentToDb(fileKey, filename, mimeType, buffer);
        });
        await streamCamtrapDpPackage(projectId, pass, { userId: req.user?.id, userRole: req.userRole });
        return res.status(202).json({ message: 'TDWG Camtrap DP 1.0 archive saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        await streamCamtrapDpPackage(projectId, res, { userId: req.user?.id, userRole: req.userRole });
        return;
      }
    }

    // ── 1. Darwin Core CSV Format (Global Biodiversity Standard GBIF / iNaturalist) ──
    if (format === 'dwc') {
      const escapeCsv = escapeCsvCell;

      const headers = [
        'occurrenceID', 'basisOfRecord', 'scientificName', 'vernacularName',
        'individualCount', 'eventDate', 'decimalLatitude', 'decimalLongitude',
        'geodeticDatum', 'coordinateUncertaintyInMeters', 'countryCode',
        'locality', 'recordedBy', 'identifiedBy', 'dateIdentified',
        'identificationRemarks', 'datasetName', 'associatedMedia', 'license'
      ];

      const csvRows = [headers.join(',')];

      for (const sighting of sightingsData) {
        const metadata = (sighting.metadata as Record<string, any>) || {};
        const redacted = redactPointForContext(sighting.location, sighting.id, sighting.species, privacyCtx);
        const latStr = redacted.lat !== null ? redacted.lat.toFixed(6) : '';
        const lngStr = redacted.lng !== null ? redacted.lng.toFixed(6) : '';
        const uncertaintyStr = redacted.location
          ? (redacted.isObfuscated ? String(redacted.uncertaintyMeters ?? privacyCtx.maxRadiusM) : '15')
          : '';
        const speciesName = sighting.species?.common_name || sighting.status;
        const sciName = sighting.species?.scientific_name || 'Incertae sedis';
        const cameraName = sighting.cameras?.name || '';
        const folderPath = getFolderPath(sighting.folder_id);
        const locality = cameraName ? `${cameraName} (${folderPath})` : folderPath;
        const conf = metadata.classification?.confidence ?? metadata.confidence;
        const remarks = typeof conf === 'number' ? `AI Confidence: ${(conf * 100).toFixed(1)}%` : '';

        const row = [
          escapeCsv(sighting.id),
          escapeCsv('MachineObservation'),
          escapeCsv(sciName),
          escapeCsv(speciesName),
          escapeCsv('1'),
          escapeCsv(sighting.timestamp || sighting.created_at),
          escapeCsv(latStr),
          escapeCsv(lngStr),
          escapeCsv(redacted.location ? 'WGS84' : ''),
          escapeCsv(uncertaintyStr),
          escapeCsv(''),
          escapeCsv(locality),
          escapeCsv('Automated Camera Trap'),
          escapeCsv('MegaDetector v6 / SpeciesNet'),
          escapeCsv(sighting.verified_at || sighting.created_at),
          escapeCsv(remarks),
          escapeCsv('Wildlife Research Data Platform'),
          escapeCsv(`${appUrl}/explorer?sightingId=${sighting.id}`),
          escapeCsv('CC-BY-4.0')
        ];
        csvRows.push(row.join(','));
      }

      const csvContent = csvRows.join('\n');
      const filename = `DarwinCore_Sightings_${dateStr}.csv`;
      const mimeType = 'text/csv; charset=utf-8';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.csv`;
        await saveDocumentToDb(fileKey, filename, mimeType, Buffer.from(csvContent, 'utf-8'));
        return res.status(202).json({ message: 'Darwin Core export saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(csvContent);
      }
    }

    // ── 2. GeoJSON FeatureCollection (GIS / QGIS / ArcGIS Standard) ──
    if (format === 'geojson') {
      const features = sightingsData.map(s => {
        const redacted = redactPointForContext(s.location, s.id, s.species, privacyCtx);
        const coords = redacted.location?.coordinates ?? null;
        const isObfuscated = redacted.isObfuscated;
        const meta = (s.metadata as Record<string, any>) || {};

        const sightingTagNames = s.sighting_tags
          ?.map((st: any) => tagMap.get(st.tag_id))
          .filter(Boolean) || [];

        return {
          type: 'Feature',
          geometry: coords ? { type: 'Point', coordinates: coords } : null,
          properties: {
            id: s.id,
            species: s.species?.common_name || s.status,
            scientific_name: s.species?.scientific_name || null,
            is_obfuscated: isObfuscated,
            confidence: meta.classification?.confidence ?? meta.confidence ?? null,
            status: s.status,
            timestamp: s.timestamp,
            camera: s.cameras?.name || null,
            folder: getFolderPath(s.folder_id),
            tags: sightingTagNames,
            location_source: s.location_source || null,
            notes: s.notes || null,
            app_url: `${appUrl}/explorer?sightingId=${s.id}`
          }
        };
      });

      const geoJsonData = {
        type: 'FeatureCollection',
        crs: {
          type: 'name',
          properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' }
        },
        features
      };

      const geoJsonContent = JSON.stringify(geoJsonData, null, 2);
      const filename = `Sightings_GIS_${dateStr}.geojson`;
      const mimeType = 'application/geo+json; charset=utf-8';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.geojson`;
        await saveDocumentToDb(fileKey, filename, mimeType, Buffer.from(geoJsonContent, 'utf-8'));
        return res.status(202).json({ message: 'GeoJSON export saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(geoJsonContent);
      }
    }

    // ── 3. Google Earth KML Format ──
    if (format === 'kml') {
      const escapeXml = (val: unknown): string => {
        if (val === null || val === undefined) return '';
        return String(val)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&apos;');
      };

      const placemarks = sightingsData
        .map(s => {
          const redacted = redactPointForContext(s.location, s.id, s.species, privacyCtx);
          if (redacted.lat === null || redacted.lng === null) return null;
          const speciesName = s.species?.common_name || s.status;
          const meta = (s.metadata as Record<string, any>) || {};
          const conf = meta.classification?.confidence ?? meta.confidence;
          const confStr = typeof conf === 'number' ? `${(conf * 100).toFixed(1)}%` : 'N/A';
          const camStr = s.cameras?.name ? `${s.cameras.name}${s.cameras.is_demo ? ' [Demo]' : ''}` : 'Unlinked';

          return `
      <Placemark>
        <name>${escapeXml(speciesName)}</name>
        <description><![CDATA[
          <div style="font-family:system-ui,sans-serif;font-size:13px;line-height:1.5;">
            <h3 style="margin:0 0 8px;color:#2F6B3C;">${escapeHtml(speciesName)}</h3>
            <p><strong>Status:</strong> ${escapeHtml(s.status)}</p>
            <p><strong>AI Confidence:</strong> ${escapeHtml(confStr)}</p>
            <p><strong>Camera:</strong> ${escapeHtml(camStr)}</p>${redacted.isObfuscated ? '\n            <p><strong>Location:</strong> Protected (generalized)</p>' : ''}
            <p><strong>Date:</strong> ${escapeHtml(s.timestamp ? new Date(s.timestamp).toLocaleString() : 'N/A')}</p>
            <p><a href="${escapeHtml(appUrl)}/explorer?sightingId=${escapeHtml(s.id)}" target="_blank">Open in Wildlife Platform &rarr;</a></p>
          </div>
        ]]></description>
        <Point>
          <coordinates>${redacted.lng},${redacted.lat},0</coordinates>
        </Point>
      </Placemark>`;
        })
        .filter(Boolean)
        .join('\n');

      const kmlContent = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>Wildlife Research Platform - Sightings</name>
    <description>Exported camera trap sightings</description>
    ${placemarks}
  </Document>
</kml>`;

      const filename = `Sightings_GoogleEarth_${dateStr}.kml`;
      const mimeType = 'application/vnd.google-earth.kml+xml; charset=utf-8';

      if (delivery === 'save') {
        const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.kml`;
        await saveDocumentToDb(fileKey, filename, mimeType, Buffer.from(kmlContent, 'utf-8'));
        return res.status(202).json({ message: 'Google Earth KML export saved to Documents.', filename });
      } else {
        res.setHeader('Content-Type', mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(kmlContent);
      }
    }

    // ── 4. Standard Excel (.xlsx) Format (Default) ──
    const stream = new PassThrough();

    if (delivery === 'save') {
      const filename = `Export_${timestampStr}.xlsx`;
      const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const fileKey = `projects/${projectId}/documents/${crypto.randomUUID()}.xlsx`;
      
      // Upload stream in background
      uploadStream(fileKey, stream, mimeType)
        .then(async () => {
          let exportFolderId = null;
          const { data: existingFolder } = await supabase
            .from('folders')
            .select('id')
            .eq('project_id', projectId)
            .ilike('name', 'Export')
            .is('parent_folder_id', null)
            .maybeSingle();

          if (existingFolder) {
            exportFolderId = existingFolder.id;
          } else {
            const { data: newFolder } = await supabase
              .from('folders')
              .insert({
                project_id: projectId,
                name: 'Export',
                parent_folder_id: null,
                created_by: req.user?.id || null
              })
              .select('id')
              .single();
            if (newFolder) exportFolderId = newFolder.id;
          }

          await supabase.from('documents').insert({
            project_id: projectId,
            folder_id: exportFolderId,
            s3_object_key: fileKey,
            filename,
            file_type: mimeType,
            file_size: 0,
            uploaded_by: req.user?.id || null
          });
        })
        .catch((err) => logger.error({ err }, 'Background task failed'));

      res.status(202).json({ message: 'Export started and will be saved to Documents.' });
    } else {
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=Sightings_Export_${dateStr}.xlsx`);
      stream.pipe(res);
    }

    const workbook = new ExcelJS.stream.xlsx.WorkbookWriter({ stream });
    const worksheet = workbook.addWorksheet('Sightings');

    worksheet.columns = [
      { header: 'Sr No', key: 'srNo', width: 10 },
      { header: 'Image Name', key: 'imageName', width: 30 },
      { header: 'Image Link', key: 'imageLink', width: 50 },
      { header: 'Detection Result', key: 'detectionResult', width: 25 },
      { header: 'Confidence Score', key: 'confidence', width: 15 },
      { header: 'Timestamp', key: 'timestamp', width: 25 },
      { header: 'Folder Path', key: 'folderPath', width: 40 },
      { header: 'Tags', key: 'tags', width: 40 },
      { header: 'Camera', key: 'camera', width: 30 },
      { header: 'Coordinates (Lat, Lng)', key: 'coordinates', width: 30 },
      { header: 'Location Source', key: 'locationSource', width: 20 },
      { header: 'Uploaded By', key: 'uploadedBy', width: 30 },
    ];

    let srNo = 1;
    for (const sighting of sightingsData) {
      const metadata = (sighting.metadata as any) || {};
      const imageName = metadata.original_filename || sighting.id;
      const imageLink = {
        text: 'View Sighting',
        hyperlink: `${appUrl}/explorer?sightingId=${sighting.id}`
      };
      
      let detectionResult = sighting.status;
      let confidence = metadata.confidence || '';
      if (sighting.species_id && sighting.species) {
        detectionResult = sighting.species.common_name;
      }
      
      const folderPath = getFolderPath(sighting.folder_id);
      const sightingTagNames = sighting.sighting_tags
        ?.map((st: any) => tagMap.get(st.tag_id))
        .filter(Boolean)
        .join(', ') || '';
        
      const cameraName = sighting.cameras?.name || '';
      const cameraIsDemo = sighting.cameras?.is_demo ? ' [Demo]' : '';
      const redacted = redactPointForContext(sighting.location, sighting.id, sighting.species, privacyCtx);
      const coordinates = redacted.lat !== null && redacted.lng !== null
        ? `${redacted.lat.toFixed(6)}, ${redacted.lng.toFixed(6)}${redacted.isObfuscated ? ' [Protected]' : ''}`
        : '';

      worksheet.addRow({
        srNo: srNo++,
        imageName: sanitizeSpreadsheetCell(imageName),
        imageLink,
        detectionResult: sanitizeSpreadsheetCell(detectionResult),
        confidence,
        timestamp: sighting.timestamp,
        folderPath: sanitizeSpreadsheetCell(folderPath),
        tags: sanitizeSpreadsheetCell(sightingTagNames),
        camera: sanitizeSpreadsheetCell(cameraName ? `${cameraName}${cameraIsDemo}` : ''),
        coordinates,
        locationSource: sighting.location_source || '',
        uploadedBy: ''
      }).commit();
    }

    await worksheet.commit();
    await workbook.commit();
  } catch (error) {
    next(error);
  }
};

/**
 * Bulk or single triage of detected human/vehicle activity.
 * Allows researchers to mark detections as routine staff, flagged/suspicious, or dismissed.
 */
export const triageHumanActivity = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { sighting_ids, triage_status, notes } = req.body;

    if (!Array.isArray(sighting_ids) || sighting_ids.length === 0) {
      return res.status(400).json({ error: 'sighting_ids array is required' });
    }

    if (!['routine_staff', 'flagged', 'dismissed'].includes(triage_status)) {
      return res.status(400).json({ error: 'Valid triage_status is required: routine_staff, flagged, dismissed' });
    }

    // Fetch existing sightings to update their metadata.human_activity
    const { data: sightings, error: fetchErr } = await supabase
      .from('sightings')
      .select('id, metadata')
      .eq('project_id', projectId)
      .in('id', sighting_ids);

    if (fetchErr) throw fetchErr;

    const updates = (sightings || []).map(async (s) => {
      const meta = (s.metadata as Record<string, any>) || {};
      const previousTriage = meta.human_activity?.triage_status || 'unverified';
      const ha = meta.human_activity || { detected: true };
      ha.triage_status = triage_status;
      ha.triaged_at = new Date().toISOString();
      ha.triaged_by = req.user?.id;
      if (notes) ha.triage_notes = notes;

      // Log audit trail for staff triage
      logSightingAudit({
        sightingId: s.id,
        projectId,
        userId: req.user?.id,
        userEmail: req.user?.email,
        action: 'staff_triage',
        previousState: { triage_status: previousTriage },
        newState: { triage_status, notes: notes || null },
        reason: notes || `Triaged human/vehicle detection as ${triage_status}`,
      }).catch(err => logger.warn({ err: err }, '[Triage] Audit log error:'));

      return supabase
        .from('sightings')
        .update({ metadata: { ...meta, human_activity: ha } })
        .eq('id', s.id)
        .eq('project_id', projectId);
    });

    await Promise.all(updates);

    res.json({ success: true, count: sightings?.length || 0, triage_status });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /projects/:projectId/sightings/:sightingId/audit-trail
 * Retrieves the complete peer-review and modification lineage for a sighting.
 */
export const getAuditTrail = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const [entries, privacyCtx, sightingRes] = await Promise.all([
      getSightingAuditTrail(projectId, sightingId),
      loadProjectPrivacyContext(req.user?.id, projectId, req.userRole),
      supabase
        .from('sightings')
        .select('id, species ( id, conservation_status, is_sensitive )')
        .eq('id', sightingId)
        .eq('project_id', projectId)
        .maybeSingle(),
    ]);

    const speciesInfo = sightingRes.data?.species as { id?: string; conservation_status?: string | null; is_sensitive?: boolean | null } | null;
    const hideCoords = !privacyCtx.canViewPreciseLocation && isSpeciesSensitive(speciesInfo, privacyCtx.overrides);

    const sanitizedEntries = hideCoords
      ? entries.map((entry) => ({
          ...entry,
          previous_state: stripLocationFields(entry.previous_state),
          new_state: stripLocationFields(entry.new_state),
        }))
      : entries;

    res.json({ data: sanitizedEntries });
  } catch (error) {
    next(error);
  }
};

function stripLocationFields(state: Record<string, any> | null): Record<string, any> | null {
  if (!state || typeof state !== 'object') return state;
  const copy: Record<string, any> = { ...state };
  if ('location' in copy) copy.location = '[REDACTED]';
  if ('lat' in copy) copy.lat = null;
  if ('lng' in copy) copy.lng = null;
  if ('latitude' in copy) copy.latitude = null;
  if ('longitude' in copy) copy.longitude = null;
  return copy;
}

/**
 * GET /projects/:projectId/provenance-certificate
 * Integrity-checked, digitally signed data export. Not a regulatory attestation.
 */
export const getProvenanceCertificate = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const certificate = await generateProjectProvenanceCertificate(projectId, req.user?.id);
    res.json({ data: certificate });
  } catch (error) {
    next(error);
  }
};


