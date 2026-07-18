import { Request, Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { APIError } from './error.middleware';

export interface AuthenticatedRequest extends Request {
  user?: any; // Supabase user object
}

export const authMiddleware = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new APIError('Missing or invalid authorization header', 'UNAUTHORIZED', 401);
    }

    const token = authHeader.split(' ')[1];
    
    // Using Supabase to verify the JWT
    const { data: { user }, error } = await supabase.auth.getUser(token);
    
    if (error || !user) {
      throw new APIError('Invalid or expired token', 'UNAUTHORIZED', 401);
    }

    // Attach user to request
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};
