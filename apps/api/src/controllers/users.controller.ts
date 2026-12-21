import { logger } from '../utils/logger';
import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { APIError } from '../middleware/error.middleware';
import { deleteProjectS3Folder } from '../services/storage.service';

export const syncUser = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user.id;
    const email = req.user.email || '';
    const fullName = req.user.user_metadata?.full_name || '';

    // Upsert into public.users — ONLY syncs profile, does NOT auto-accept invitations.
    // Invitation acceptance is always explicit via POST /invitations/:id/accept
    const { error: upsertError } = await supabase
      .from('users')
      .upsert({ id: userId, email, full_name: fullName });

    if (upsertError) throw upsertError;

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/users/me/export
 * GDPR Articles 15 & 20 (Right of Access & Data Portability).
 * Exports personal profile, memberships, invitations, comments, and activity records.
 */
export const exportMyData = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user.id;
    const userEmail = (req.user.email || '').toLowerCase();

    const [
      profileRes,
      membershipsRes,
      commentsRes,
      activityRes,
      auditRes,
      invitesRes,
    ] = await Promise.all([
      supabase.from('users').select('id, email, full_name, created_at, updated_at').eq('id', userId).maybeSingle(),
      supabase.from('project_members').select('project_id, role, created_at, projects(id, name)').eq('user_id', userId),
      supabase.from('sighting_comments').select('id, sighting_id, body, created_at, updated_at').eq('user_id', userId),
      supabase.from('activity_log').select('id, project_id, action, target_type, target_id, timestamp').eq('user_id', userId),
      supabase.from('sighting_audit_logs').select('id, project_id, sighting_id, action, reason, timestamp').eq('user_id', userId),
      userEmail
        ? supabase.from('invitations').select('id, project_id, email, role, status, created_at, accepted_at').ilike('email', userEmail)
        : Promise.resolve({ data: [], error: null }),
    ]);

    const exportBundle = {
      exported_at: new Date().toISOString(),
      subject_id: userId,
      profile: profileRes.data || { id: userId, email: userEmail },
      project_memberships: membershipsRes.data || [],
      invitations: invitesRes.data || [],
      comments: commentsRes.data || [],
      activity_log: activityRes.data || [],
      scientific_audit_entries: auditRes.data || [],
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="wildlifedata-personal-data-export.json"');
    res.send(JSON.stringify(exportBundle, null, 2));
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/users/me
 * GDPR Article 17 / India DPDP Right to Erasure.
 * Requires `{ "confirm": "DELETE" }` in JSON body.
 */
export const deleteMyAccount = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user.id;
    const { confirm } = req.body || {};

    if (confirm !== 'DELETE') {
      throw new APIError('Explicit confirmation { "confirm": "DELETE" } is required', 'CONFIRMATION_REQUIRED', 400);
    }

    // Check memberships to enforce sole-admin guardrail on shared projects
    const { data: myMemberships, error: memErr } = await supabase
      .from('project_members')
      .select('project_id, role')
      .eq('user_id', userId);

    if (memErr) throw memErr;

    const soloProjectIds: string[] = [];

    for (const m of myMemberships || []) {
      const { data: projectMembers } = await supabase
        .from('project_members')
        .select('user_id, role')
        .eq('project_id', m.project_id);

      const members = projectMembers || [];
      if (members.length <= 1) {
        soloProjectIds.push(m.project_id);
      } else if (m.role === 'admin') {
        const otherAdmins = members.filter(pm => pm.role === 'admin' && pm.user_id !== userId);
        if (otherAdmins.length === 0) {
          throw new APIError(
            'You are the sole admin of a shared project. Transfer the admin role to another member or delete the project before deleting your account.',
            'LAST_ADMIN',
            409
          );
        }
      }
    }

    // 1. Purge any solo-owned projects via delete_project_cascade_rpc (S3 + DB cascade incl. audit purge flag)
    for (const pid of soloProjectIds) {
      try {
        await deleteProjectS3Folder(pid);
      } catch (s3Err) {
        logger.warn({ err: s3Err }, `[deleteMyAccount] S3 cleanup notice for solo project ${pid}:`);
      }
      await supabase.rpc('delete_project_cascade_rpc', { p_project_id: pid });
    }

    // 2. Scrub mutable PII references before auth user deletion.
    //    Note: sighting_audit_logs is strictly append-only (no UPDATE) and intentionally
    //    stores no email address and no FK to users; user_id becomes a pseudonymous UUID.
    await Promise.all([
      supabase.from('sightings').update({ verified_by: null }).eq('verified_by', userId),
      supabase.from('camera_maintenance_logs').update({ performed_by_name: 'Deleted User', performed_by: null }).eq('performed_by', userId),
    ]);

    // 3. Remove remaining shared memberships
    await supabase.from('project_members').delete().eq('user_id', userId);

    // 4. Delete from Supabase Auth (cascades to public.users)
    const { error: authDelError } = await supabase.auth.admin.deleteUser(userId);
    if (authDelError) throw authDelError;

    res.json({ success: true, message: 'Your account and personal data have been permanently deleted.' });
  } catch (error) {
    next(error);
  }
};
