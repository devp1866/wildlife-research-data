import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getSpecies = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { data, error } = await supabase.from('species').select('*').order('common_name');
    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};
