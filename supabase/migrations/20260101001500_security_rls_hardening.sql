-- 015_security_rls_hardening.sql
-- Run in the Supabase SQL Editor
-- Security Hardening: Enables Row Level Security (RLS) on tables introduced in
-- Phase 3 (012_phase3_upgrades.sql) and ensures auth.users deletions cascade cleanly.

-- 1. Enable RLS on Phase 3 audit and maintenance tables so direct anon/authenticated
-- PostgREST queries cannot read researcher emails or tamper with logs.
-- The API Gateway uses service_role and enforces RBAC in middleware.
ALTER TABLE IF EXISTS public.camera_maintenance_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.sighting_audit_logs ENABLE ROW LEVEL SECURITY;

-- 2. Ensure sightings.verified_by clears cleanly on GDPR account erasure (ON DELETE SET NULL)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.table_constraints
    WHERE constraint_name = 'sightings_verified_by_fkey'
      AND table_name = 'sightings'
  ) THEN
    ALTER TABLE public.sightings DROP CONSTRAINT sightings_verified_by_fkey;
  END IF;

  ALTER TABLE public.sightings
    ADD CONSTRAINT sightings_verified_by_fkey
    FOREIGN KEY (verified_by)
    REFERENCES auth.users(id)
    ON DELETE SET NULL;
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

-- 3. Lock down Supabase's built-in `rls_auto_enable()` helper if present (`0028` / `0029`)
DO $$
BEGIN
  IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  NULL;
END $$;
