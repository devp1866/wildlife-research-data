import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getCameras = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { data, error } = await supabase
      .from('cameras')
      .select('*')
      .eq('project_id', projectId)
      .order('name');
    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};

export const createCamera = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, location, install_date } = req.body;
    
    // Convert lat/lng to PostGIS point if provided
    let locationPoint = null;
    if (location && location.lat && location.lng) {
      locationPoint = `POINT(${location.lng} ${location.lat})`;
    }

    const { data, error } = await supabase
      .from('cameras')
      .insert({ project_id: projectId, name, location: locationPoint, install_date })
      .select()
      .single();
    if (error) throw error;
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
};
