import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { APIError } from './error.middleware';
import { supabase } from '../db/supabase';

export interface AuthenticatedRequest extends Request {
  user?: any;
  userRole?: string;
}

// ── In-memory token cache ────────────────────────────────────────────────────
// Avoids verifying the same JWT on every single request.
// TTL matches typical Supabase token lifetime (1 hour), we cache for 5 min.
interface CacheEntry { user: any; exp: number; }
const tokenCache = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

function getCachedUser(token: string): any | null {
  const entry = tokenCache.get(token);
  if (!entry) return null;
  if (Date.now() >= entry.exp) {
    tokenCache.delete(token);
    return null;
  }
  return entry.user;
}

function getTokenExpiryMs(token: string): number {
  const fallback = Date.now() + CACHE_TTL_MS;
  try {
    const decoded = jwt.decode(token) as { exp?: number } | null;
    if (decoded && typeof decoded.exp === 'number') {
      const jwtExpMs = decoded.exp * 1000;
      return Math.min(fallback, jwtExpMs);
    }
  } catch {
    // Non-fatal; Supabase getUser below handles malformed tokens
  }
  return fallback;
}

function setCachedUser(token: string, user: any): void {
  const exp = getTokenExpiryMs(token);
  if (Date.now() >= exp) return; // Never cache already-expired JWTs

  // Evict oldest entries when cache grows large (>1000 tokens)
  if (tokenCache.size > 1000) {
    const firstKey = tokenCache.keys().next().value;
    if (firstKey) tokenCache.delete(firstKey);
  }
  tokenCache.set(token, { user, exp });
}

// ── Auth middleware ──────────────────────────────────────────────────────────
export const authMiddleware = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) {
      throw new APIError('Missing or invalid authorization header', 'UNAUTHORIZED', 401);
    }

    const token = authHeader.split(' ')[1];

    // 1. Check cache first
    const cached = getCachedUser(token);
    if (cached) {
      req.user = cached;
      return next();
    }

    // 2. Verify with Supabase Auth API (network call, but cached)
    const { data: { user }, error } = await supabase.auth.getUser(token);
    if (error || !user) {
      throw new APIError('Invalid or expired token', 'UNAUTHORIZED', 401);
    }

    setCachedUser(token, user);
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};
