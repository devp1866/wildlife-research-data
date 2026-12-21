import { Router, NextFunction } from 'express';
import { getSpecies } from '../controllers/species.controller';
import { createProject } from '../controllers/projects.controller';
import { syncUser, exportMyData, deleteMyAccount } from '../controllers/users.controller';
import { authMiddleware, AuthenticatedRequest } from '../middleware/auth.middleware';
import { getMyPendingInvites, acceptInvite, rejectInvite } from '../controllers/invites.controller';
import { verifyProvenanceCertificate } from '../services/audit.service';
import { validate } from '../middleware/validate.middleware';
import { createProjectSchema, deleteMeSchema, verifyCertificateSchema } from '../schemas/api.schemas';
import { supabase } from '../db/supabase';

const router = Router();

// Users & GDPR Data Subject Rights (DSR)
router.post('/users/sync', authMiddleware, syncUser);
router.get('/users/me/export', authMiddleware, exportMyData);
router.delete('/users/me', authMiddleware, validate({ body: deleteMeSchema }), deleteMyAccount);

// Projects
router.post('/projects', authMiddleware, validate({ body: createProjectSchema }), createProject);

// Get all projects the user is a member of
router.get('/projects', authMiddleware, async (req: AuthenticatedRequest, res, next: NextFunction) => {
  try {
    const { data, error } = await supabase
      .from('project_members')
      .select('role, projects(id, name, description, empty_frame_policy, timezone, created_at)')
      .eq('user_id', req.user.id);
    
    if (error) throw error;
    
    const projects = data.map((pm: any) => ({
      ...pm.projects,
      role: pm.role
    }));
    
    res.json(projects);
  } catch (err) {
    next(err);
  }
});

// Global species list requires authentication, but not a specific project role
router.get('/species', authMiddleware, getSpecies);

// Global invitation routes — not project-scoped since invitee may not be a member yet
router.get('/invitations/pending', authMiddleware, getMyPendingInvites);
router.post('/invitations/:inviteId/accept', authMiddleware, acceptInvite);
router.post('/invitations/:inviteId/reject', authMiddleware, rejectInvite);

// Verify signed provenance export certificate & project audit chain
router.post('/certificates/verify', authMiddleware, validate({ body: verifyCertificateSchema }), async (req: AuthenticatedRequest, res, next: NextFunction) => {
  try {
    const result = await verifyProvenanceCertificate(req.body || {});
    res.json({ data: result });
  } catch (err) {
    next(err);
  }
});

export default router;
