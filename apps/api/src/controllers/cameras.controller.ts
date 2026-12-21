import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { assertResourceInProject, assertValidUuid, validateLatLng } from '../utils/security';
import { isValidIanaTimezone } from '../utils/time';

// Coordinate validation helper (server-side, finite bounds)
function validateCoordinates(lat: unknown, lng: unknown): string | null {
  const res = validateLatLng(lat, lng);
  return 'error' in res ? res.error : null;
}

import {
  getSensitiveCameraIds,
  loadProjectPrivacyContext,
  redactCameraLocationForContext,
} from '../services/location-privacy.service';
import { 
  getFleetHealthOverview, 
  calculateCameraHealth, 
  logCameraMaintenance, 
  getCameraMaintenanceLogs 
} from '../services/camera-health.service';

// ---------------------------------------------------------------------------
// GET /projects/:projectId/cameras
// ---------------------------------------------------------------------------
export const getCameras = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const [camsRes, privacyCtx] = await Promise.all([
      supabase.from('cameras').select('*').eq('project_id', projectId).order('name'),
      loadProjectPrivacyContext(req.user?.id, projectId, req.userRole),
    ]);
    if (camsRes.error) throw camsRes.error;

    const sensitiveCameraIds = privacyCtx.canViewPreciseLocation
      ? new Set<string>()
      : await getSensitiveCameraIds(projectId, privacyCtx.overrides);

    // Parse PostGIS WKB strings and redact coordinates of cameras hosting sensitive species
    const parsedData = (camsRes.data || []).map((cam) => {
      const redacted = redactCameraLocationForContext(
        cam.location,
        cam.id,
        sensitiveCameraIds,
        privacyCtx
      );
      return {
        ...cam,
        location: redacted.location,
        is_obfuscated: redacted.isObfuscated,
      };
    });

    res.json({ data: parsedData });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// POST /projects/:projectId/cameras
// ---------------------------------------------------------------------------
export const createCamera = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, location, install_date, is_demo, timezone } = req.body;

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Camera name is required' } });
    }

    let cleanTimezone: string | null = null;
    if (timezone !== undefined && timezone !== null && String(timezone).trim() !== '') {
      if (!isValidIanaTimezone(timezone)) {
        return res.status(400).json({ error: { code: 'INVALID_TIMEZONE', message: 'Invalid IANA timezone identifier' } });
      }
      cleanTimezone = timezone.trim();
    }

    let locationPoint: string | null = null;
    if (location && location.lat !== undefined && location.lng !== undefined) {
      const validationError = validateCoordinates(location.lat, location.lng);
      if (validationError) {
        return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: validationError } });
      }
      locationPoint = `POINT(${location.lng} ${location.lat})`;
    }

    const { data, error } = await supabase
      .from('cameras')
      .insert({
        project_id: projectId,
        name: name.trim(),
        location: locationPoint,
        install_date: install_date || null,
        is_demo: is_demo === true || is_demo === 'true' ? true : false,
        timezone: cleanTimezone,
      })
      .select()
      .single();

    if (error) throw error;
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// PATCH /projects/:projectId/cameras/:cameraId
// ---------------------------------------------------------------------------
export const updateCamera = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, cameraId } = req.params;
    assertValidUuid(cameraId, 'cameraId');
    const { name, location, install_date, is_demo } = req.body;

    // Verify the camera belongs to this project (prevents cross-project tampering)
    const { data: existing, error: fetchError } = await supabase
      .from('cameras')
      .select('id')
      .eq('id', cameraId)
      .eq('project_id', projectId)
      .single();

    if (fetchError || !existing) {
      return res.status(404).json({ error: { code: 'CAMERA_NOT_FOUND', message: 'Camera not found in this project' } });
    }

    const updatePayload: Record<string, unknown> = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Camera name cannot be empty' } });
      }
      updatePayload.name = name.trim();
    }

    if (location !== undefined) {
      if (location === null) {
        updatePayload.location = null;
      } else if (location.lat !== undefined && location.lng !== undefined) {
        const validationError = validateCoordinates(location.lat, location.lng);
        if (validationError) {
          return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: validationError } });
        }
        updatePayload.location = `POINT(${location.lng} ${location.lat})`;
      } else {
        return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Location must contain lat and lng' } });
      }
    }

    if (install_date !== undefined) updatePayload.install_date = install_date || null;
    if (is_demo !== undefined) updatePayload.is_demo = is_demo === true || is_demo === 'true';
    if (req.body.timezone !== undefined) {
      if (req.body.timezone === null || String(req.body.timezone).trim() === '') {
        updatePayload.timezone = null;
      } else if (!isValidIanaTimezone(req.body.timezone)) {
        return res.status(400).json({ error: { code: 'INVALID_TIMEZONE', message: 'Invalid IANA timezone identifier' } });
      } else {
        updatePayload.timezone = String(req.body.timezone).trim();
      }
    }
    if (req.body.battery_type !== undefined) updatePayload.battery_type = req.body.battery_type;
    if (req.body.sd_card_capacity_gb !== undefined) updatePayload.sd_card_capacity_gb = Number(req.body.sd_card_capacity_gb);
    if (req.body.maintenance_interval_days !== undefined) updatePayload.maintenance_interval_days = Number(req.body.maintenance_interval_days);
    if (req.body.hardware_notes !== undefined) updatePayload.hardware_notes = req.body.hardware_notes;

    const { data, error } = await supabase
      .from('cameras')
      .update(updatePayload)
      .eq('id', cameraId)
      .eq('project_id', projectId)
      .select()
      .single();

    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// DELETE /projects/:projectId/cameras/:cameraId
// ---------------------------------------------------------------------------
export const deleteCamera = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, cameraId } = req.params;

    // Verify ownership before deleting
    const { data: existing, error: fetchError } = await supabase
      .from('cameras')
      .select('id')
      .eq('id', cameraId)
      .eq('project_id', projectId)
      .single();

    if (fetchError || !existing) {
      return res.status(404).json({ error: { code: 'CAMERA_NOT_FOUND', message: 'Camera not found in this project' } });
    }

    // ON DELETE SET NULL is already defined on sightings.camera_id FK —
    // deleting a camera sets sightings.camera_id = NULL automatically.
    // location_source on those sightings is NOT changed (it records history of how
    // the location was resolved at write-time per Architecture.md §3.6).
    const { error } = await supabase
      .from('cameras')
      .delete()
      .eq('id', cameraId)
      .eq('project_id', projectId);

    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// GET /projects/:projectId/cameras/fleet-health
// ---------------------------------------------------------------------------
export const getFleetHealth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const overview = await getFleetHealthOverview(projectId);
    res.json({ data: overview });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// GET /projects/:projectId/cameras/:cameraId/health
// ---------------------------------------------------------------------------
export const getCameraHealth = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, cameraId } = req.params;
    const { data: camera, error: camErr } = await supabase
      .from('cameras')
      .select('*')
      .eq('id', cameraId)
      .eq('project_id', projectId)
      .single();

    if (camErr || !camera) {
      return res.status(404).json({ error: { code: 'CAMERA_NOT_FOUND', message: 'Camera station not found' } });
    }

    // Sightings count for this camera
    const { data: sightings } = await supabase
      .from('sightings')
      .select('created_at')
      .eq('camera_id', cameraId)
      .eq('project_id', projectId);

    const camSightings = sightings || [];
    const batteryInstallDate = camera.battery_install_date ? new Date(camera.battery_install_date).getTime() : 0;
    const photosSinceBattery = batteryInstallDate > 0
      ? camSightings.filter(s => new Date(s.created_at).getTime() >= batteryInstallDate).length
      : camSightings.length;

    // Check last SD swap
    let photosSinceSdSwap = camSightings.length;
    try {
      const { data: lastSwap } = await supabase
        .from('camera_maintenance_logs')
        .select('performed_at')
        .eq('camera_id', cameraId)
        .eq('project_id', projectId)
        .eq('action_type', 'sd_swap')
        .order('performed_at', { ascending: false })
        .limit(1)
        .single();

      if (lastSwap?.performed_at) {
        const swapTime = new Date(lastSwap.performed_at).getTime();
        photosSinceSdSwap = camSightings.filter(s => new Date(s.created_at).getTime() >= swapTime).length;
      }
    } catch {
      // Ignore if table not present
    }

    const health = calculateCameraHealth(camera, photosSinceBattery, photosSinceSdSwap);
    res.json({ data: health });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// POST /projects/:projectId/cameras/:cameraId/maintenance
// ---------------------------------------------------------------------------
export const logMaintenance = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, cameraId } = req.params;
    await assertResourceInProject('cameras', cameraId, projectId, 'Camera');
    const { action_type, battery_type, battery_level_before, sd_card_status, notes } = req.body;

    if (!action_type) {
      return res.status(400).json({ error: 'action_type is required' });
    }

    const validActions = ['battery_change', 'sd_swap', 'lens_cleaning', 'relocation', 'general_inspection'];
    if (!validActions.includes(action_type)) {
      return res.status(400).json({ error: `Invalid action_type. Must be one of: ${validActions.join(', ')}` });
    }

    const result = await logCameraMaintenance(projectId, cameraId, {
      action_type,
      battery_type,
      battery_level_before,
      sd_card_status,
      notes,
      performed_by: req.user?.id,
      performed_by_name: req.user?.email || 'Field Researcher',
    });

    res.status(201).json({ data: result });
  } catch (error) {
    next(error);
  }
};

// ---------------------------------------------------------------------------
// GET /projects/:projectId/cameras/:cameraId/maintenance-logs
// ---------------------------------------------------------------------------
export const getMaintenanceLogs = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, cameraId } = req.params;
    await assertResourceInProject('cameras', cameraId, projectId, 'Camera');
    const logs = await getCameraMaintenanceLogs(projectId, cameraId);
    res.json({ data: logs });
  } catch (error) {
    next(error);
  }
};

