import { Response, NextFunction } from 'express';
import { supabase } from '../../db/supabase';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { logger } from '../../utils/logger';
import { deleteFile } from '../../services/storage.service';
import { parseWkbPoint } from '../../utils/geo';
import { getOrCreateSpecies } from '../../services/taxonomy.service';
import {
  loadProjectPrivacyContext,
  redactPointForContext,
} from '../../services/location-privacy.service';
import { publishProjectEvent } from '../../services/events.service';
import {
  assertResourceInProject,
  assertValidUuid,
  validateLatLng,
} from '../../utils/security';
import { logSightingAudit } from '../../services/audit.service';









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

    const { data, error } = await query.select('*, species ( id, common_name, scientific_name, conservation_status, is_sensitive )');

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
      ? redactPointForContext(verifiedResult.location, verifiedResult.camera_id, verifiedResult.species, privacyCtx)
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
      const redactedUpdated = redactPointForContext(updatedRow.location, updatedRow.camera_id, spForCheck, privacyCtx);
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
