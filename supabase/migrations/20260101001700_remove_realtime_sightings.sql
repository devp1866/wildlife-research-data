-- 017_remove_realtime_sightings.sql
-- Additive, idempotent migration fixing Realtime / RLS mismatch.
-- Removes public.sightings from supabase_realtime so raw rows (including exact
-- coordinates of sensitive species) can never bypass RBAC/HMAC redaction.
-- Live updates now stream { type, sightingId, status } via authenticated API SSE.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'sightings'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.sightings;
  END IF;
END $$;

ALTER TABLE public.sightings REPLICA IDENTITY DEFAULT;
