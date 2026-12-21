import { Response, NextFunction } from 'express';
import { supabase } from '../../db/supabase';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { logger } from '../../utils/logger';
import { enqueueDetectJob } from '../../services/queue.service';
import { publishProjectEvent } from '../../services/events.service';
import { logSightingAudit } from '../../services/audit.service';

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

