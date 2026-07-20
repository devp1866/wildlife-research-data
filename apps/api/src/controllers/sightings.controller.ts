import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { uploadObject, getPresignedDownloadUrl, deleteFile } from '../services/storage.service';
import { detectQueue } from '../services/queue.service';
import crypto from 'crypto';
import path from 'path';

export const getSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder, tags, sort } = req.query;

    const selectString = tags 
      ? `*, species ( common_name, scientific_name ), sighting_tags!inner ( tag_id )`
      : `*, species ( common_name, scientific_name ), sighting_tags ( tag_id )`;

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

    if (sort === 'date_asc') {
      query = query.order('timestamp', { ascending: true });
    } else if (sort === 'species') {
      query = query.order('species_id', { ascending: true });
    } else {
      query = query.order('timestamp', { ascending: false });
    }

    const { data, error } = await query;
    if (error) throw error;
    
    // Format tags and fetch presigned URLs
    const formattedPromises = data.map(async (s) => {
      const { sighting_tags, ...rest } = s;
      
      let mediaUrl = null;
      if (rest.s3_object_key) {
        try {
          mediaUrl = await getPresignedDownloadUrl(rest.s3_object_key);
        } catch (err) {
          console.error(`Failed to get presigned URL for ${rest.s3_object_key}`, err);
        }
      }

      return {
        ...rest,
        mediaUrl,
        tags: sighting_tags ? sighting_tags.map((st: any) => st.tag_id) : []
      };
    });

    const formattedData = await Promise.all(formattedPromises);

    res.json({ data: formattedData });
  } catch (error) {
    next(error);
  }
};

export const uploadMedia = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { folder_id, empty_frame_policy } = req.body;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    // Validation
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'];
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return res.status(400).json({ error: 'Invalid file type. Only JPEG, PNG, WEBP, and MP4 are allowed.' });
    }

    if (file.size > 50 * 1024 * 1024) { // 50MB max
      return res.status(400).json({ error: 'File size exceeds 50MB limit.' });
    }

    // Upload to S3 with project-scoped path
    const uuid = crypto.randomUUID();
    const ext = path.extname(file.originalname);
    const key = `projects/${projectId}/${uuid}${ext}`;

    await uploadObject(key, file.buffer, file.mimetype);

    // Metadata
    const metadata = {
      empty_frame_policy: empty_frame_policy || 'keep',
      original_filename: file.originalname,
      mime_type: file.mimetype,
      file_size: file.size
    };

    // Create Sighting Row
    const { data: sighting, error } = await supabase
      .from('sightings')
      .insert({
        project_id: projectId,
        folder_id: folder_id || null,
        s3_object_key: key,
        status: 'unprocessed',
        timestamp: new Date().toISOString(),
        metadata
      })
      .select()
      .single();

    if (error) {
      // Best effort cleanup if DB insert fails
      console.error('DB Insert failed, should delete S3 object', error);
      throw error;
    }

    // Enqueue the ML detection job (non-blocking — upload response doesn't wait for ML)
    const emptyFramePolicy = (metadata.empty_frame_policy as 'keep' | 'discard') || 'keep';
    await detectQueue.add('detect-species', {
      sightingId: sighting.id,
      s3ObjectKey: key,
      projectId,
      emptyFramePolicy,
      mimeType: file.mimetype,
      originalFilename: file.originalname,
    });

    res.status(201).json({ data: sighting });
  } catch (error) {
    next(error);
  }
};

export const createManualSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { species_id, folder_id, location, timestamp, notes, tags } = req.body;
    
    let locationPoint = null;
    if (location && location.lat && location.lng) {
      locationPoint = `POINT(${location.lng} ${location.lat})`;
    }

    const { data: sighting, error } = await supabase
      .from('sightings')
      .insert({
        project_id: projectId,
        species_id: species_id || null,
        folder_id: folder_id || null,
        location: locationPoint,
        timestamp: timestamp || new Date().toISOString(),
        notes,
        status: 'verified' // manual field observations are verified
      })
      .select()
      .single();
      
    if (error) throw error;

    if (tags && Array.isArray(tags) && tags.length > 0) {
      const tagInserts = tags.map(tag_id => ({ sighting_id: sighting.id, tag_id }));
      const { error: tagError } = await supabase.from('sighting_tags').insert(tagInserts);
      if (tagError) throw tagError;
    }

    res.status(201).json({ data: sighting });
  } catch (error) {
    next(error);
  }
};

export const assignTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const { tagId } = req.body;
    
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
    const { sightingId } = req.params;
    const { corrected_species } = req.body; // optional — if user corrects the AI guess

    const updatePayload: Record<string, unknown> = {
      status: 'verified',
      verified_by: req.user?.id,
      verified_at: new Date().toISOString(),
    };

    // If the user is correcting the species, persist the correction in metadata and map to species_id
    if (corrected_species) {
      const { data: current } = await supabase
        .from('sightings')
        .select('metadata')
        .eq('id', sightingId)
        .single();

      const existingMeta = (current?.metadata as Record<string, unknown>) || {};
      updatePayload.metadata = {
        ...existingMeta,
        verified_species: corrected_species,
      };

      // Map to DB species record
      try {
        const { data: existingSpecies } = await supabase
          .from('species')
          .select('id')
          .ilike('common_name', corrected_species)
          .maybeSingle();

        if (existingSpecies) {
          updatePayload.species_id = existingSpecies.id;
        } else {
          const { data: newSpecies } = await supabase
            .from('species')
            .insert({
              common_name: corrected_species,
              scientific_name: 'Unknown (Manual correction)',
            })
            .select('id')
            .single();
          if (newSpecies) {
            updatePayload.species_id = newSpecies.id;
          }
        }
      } catch (err) {
        console.error(`[Verify] Failed to map corrected species to DB:`, err);
      }
    }

    const { data, error } = await supabase
      .from('sightings')
      .update(updatePayload)
      .eq('id', sightingId)
      .select()
      .single();

    if (error) throw error;

    res.json({ data });
  } catch (error) {
    next(error);
  }
};

export const getNeedsReviewSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    const { data, error } = await supabase
      .from('sightings')
      .select('*, species ( common_name, scientific_name )')
      .eq('project_id', projectId)
      .eq('status', 'needs_review')
      .order('timestamp', { ascending: false });

    if (error) throw error;

    // Generate presigned URLs for images
    const formatted = await Promise.all(
      (data || []).map(async (s) => {
        let mediaUrl = null;
        if (s.s3_object_key) {
          try {
            mediaUrl = await getPresignedDownloadUrl(s.s3_object_key);
          } catch { /* skip failed URLs */ }
        }
        return { ...s, mediaUrl };
      })
    );

    res.json({ data: formatted });
  } catch (error) {
    next(error);
  }
};

export const updateSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { sightingId } = req.params;
    const { notes, folder_id } = req.body;

    const { data, error } = await supabase
      .from('sightings')
      .update({ notes, folder_id: folder_id || null })
      .eq('id', sightingId)
      .select()
      .single();

    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};

export const deleteSighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { sightingId } = req.params;

    // 1. Fetch sighting to get S3 key
    const { data: sighting, error: fetchError } = await supabase
      .from('sightings')
      .select('s3_object_key')
      .eq('id', sightingId)
      .single();

    if (fetchError) throw fetchError;

    // 2. Delete from S3 if key exists
    if (sighting?.s3_object_key) {
      try {
        await deleteFile(sighting.s3_object_key);
      } catch (err) {
        console.error(`Failed to delete S3 object ${sighting.s3_object_key}:`, err);
        // We log the error but still proceed to delete the DB record
      }
    }

    // 3. Delete from database
    const { error } = await supabase
      .from('sightings')
      .delete()
      .eq('id', sightingId);

    if (error) throw error;
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

// On-demand presigned URL — generated per image as needed by frontend
// AWS presigned URLs are production-grade: HMAC-SHA256 signed, time-limited (1hr)
export const getMediaUrl = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { sightingId } = req.params;
    const { projectId } = req.params;

    // Verify sighting belongs to this project (security check)
    const { data: sighting, error } = await supabase
      .from('sightings')
      .select('s3_object_key')
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (error || !sighting) {
      return res.status(404).json({ error: { message: 'Sighting not found' } });
    }

    if (!sighting.s3_object_key) {
      return res.status(404).json({ error: { message: 'No media attached to this sighting' } });
    }

    const url = await getPresignedDownloadUrl(sighting.s3_object_key);
    // Cache-control: presigned URLs are valid 1hr, tell browser to cache for 50min
    res.setHeader('Cache-Control', 'private, max-age=3000');
    res.json({ url });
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

// Copy a sighting (new DB record pointing to same S3 key — no storage duplication)
export const copySighting = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const { folder_id } = req.body;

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
    const { id, created_at, updated_at, timestamp, ...rest } = source;
    const { data: copy, error: copyError } = await supabase
      .from('sightings')
      .insert({
        ...rest,
        folder_id: folder_id || source.folder_id,
        notes: source.notes ? `[Copy] ${source.notes}` : '[Copy]',
        status: 'unprocessed', // reset status for the copy
      })
      .select()
      .single();

    if (copyError) throw copyError;
    res.status(201).json({ data: copy });
  } catch (error) {
    next(error);
  }
};
