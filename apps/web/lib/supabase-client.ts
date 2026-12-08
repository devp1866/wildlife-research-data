import { createClient, type Session } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseKey);

// ── Shared In-Memory Session Cache & Listener ─────────────────────────────────
// Avoids redundant async getSession() calls across concurrent API requests,
// AuthGuard, AuthNavigation, and child components during SPA navigation.
export interface AuthSnapshot {
  initialized: boolean;
  session: Session | null;
}

const SERVER_SNAPSHOT: AuthSnapshot = { initialized: false, session: null };

let cachedSession: Session | null = null;
let sessionInitialized = false;
let snapshot: AuthSnapshot = SERVER_SNAPSHOT;
let inFlightSessionPromise: Promise<Session | null> | null = null;
let listenerRegistered = false;
const listeners = new Set<() => void>();

function updateAuthSnapshot(nextInitialized: boolean, nextSession: Session | null) {
  if (
    snapshot.initialized === nextInitialized &&
    snapshot.session?.access_token === nextSession?.access_token &&
    snapshot.session?.user?.id === nextSession?.user?.id
  ) {
    return;
  }
  snapshot = { initialized: nextInitialized, session: nextSession };
  listeners.forEach((listener) => listener());
}

function ensureAuthListener() {
  if (listenerRegistered || typeof window === 'undefined') return;
  listenerRegistered = true;
  supabase.auth.onAuthStateChange((_event, session) => {
    cachedSession = session;
    sessionInitialized = true;
    updateAuthSnapshot(true, session);
  });
}

/**
 * React useSyncExternalStore subscription for hydration-safe auth UI.
 */
export function subscribeAuth(callback: () => void): () => void {
  listeners.add(callback);
  ensureAuthListener();
  if (!sessionInitialized) {
    void getCachedSession();
  }
  return () => {
    listeners.delete(callback);
  };
}

export function getAuthSnapshot(): AuthSnapshot {
  return snapshot;
}

export function getServerAuthSnapshot(): AuthSnapshot {
  return SERVER_SNAPSHOT;
}

/**
 * Synchronous read of already-resolved session for zero-flicker initial state.
 * Always returns null on SSR or before the first async session check completes.
 */
export function getSyncSession(): Session | null {
  ensureAuthListener();
  return sessionInitialized ? cachedSession : null;
}

/**
 * Resolves the current Supabase session, deduplicating concurrent requests and
 * keeping cachedSession synchronized with onAuthStateChange.
 */
export async function getCachedSession(): Promise<Session | null> {
  ensureAuthListener();

  if (sessionInitialized) {
    // Check if cached token is missing or near expiry (< 60s)
    if (!cachedSession) return null;
    const expiresAtMs = (cachedSession.expires_at ?? 0) * 1000;
    if (expiresAtMs === 0 || expiresAtMs - Date.now() >= 60_000) {
      return cachedSession;
    }
  }

  if (inFlightSessionPromise) {
    return inFlightSessionPromise;
  }

  inFlightSessionPromise = (async () => {
    try {
      let { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        session = refreshed.session;
      } else if (session.expires_at && session.expires_at * 1000 - Date.now() < 60_000) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed.session) session = refreshed.session;
      }
      cachedSession = session ?? null;
      sessionInitialized = true;
      updateAuthSnapshot(true, cachedSession);
      return cachedSession;
    } finally {
      inFlightSessionPromise = null;
    }
  })();

  return inFlightSessionPromise;
}
