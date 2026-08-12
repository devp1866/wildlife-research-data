import { Router } from 'express';
import { getSpecies } from '../controllers/species.controller';
import { createProject } from '../controllers/projects.controller';
import { syncUser } from '../controllers/users.controller';
import { authMiddleware, AuthenticatedRequest } from '../middleware/auth.middleware';
import { supabase } from '../db/supabase';

const router = Router();

// Users
router.post('/users/sync', authMiddleware, syncUser);

// Projects
router.post('/projects', authMiddleware, createProject);

// Get all projects the user is a member of
router.get('/projects', authMiddleware, async (req: AuthenticatedRequest, res) => {
  try {
    const { data, error } = await supabase
      .from('project_members')
      .select('role, projects(id, name, empty_frame_policy)')
      .eq('user_id', req.user.id);
    
    if (error) throw error;
    
    const projects = data.map((pm: any) => ({
      ...pm.projects,
      role: pm.role
    }));
    
    res.json(projects);
  } catch (err: any) {
    console.error("Error fetching projects:", err);
    res.status(500).json({ error: err.message });
  }
});

// Global species list requires authentication, but not a specific project role
router.get('/species', authMiddleware, getSpecies);

export default router;
