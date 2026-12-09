-- =============================================================================
-- Wildlife Research Platform — Safe Supabase Reset Script
-- =============================================================================
-- Purpose:
--   Cleanly wipes all application tables, enums, RPC functions, and removes any
--   legacy `public.postgis` installation (which leaves `public.spatial_ref_sys`
--   exposed in Security Advisor) WITHOUT running `DROP SCHEMA public CASCADE`,
--   preserving Supabase's built-in `public` schema grants and system schemas.
--
-- Usage:
--   1. Back up anything needed first (Database -> Backups).
--   2. Run this script in Supabase Dashboard -> SQL Editor.
--   3. Immediately run `fresh_setup.sql` (next file) to recreate everything cleanly.
-- =============================================================================

-- 1. Drop all application tables (CASCADE clears foreign keys, indexes, RLS,
--    constraints, and removes `sightings` from `supabase_realtime`).
DROP TABLE IF EXISTS
  public.sighting_audit_logs,
  public.camera_maintenance_logs,
  public.sighting_comments,
  public.activity_log,
  public.invitations,
  public.permission_overrides,
  public.document_tags,
  public.documents,
  public.sighting_tags,
  public.sightings,
  public.tags,
  public.folders,
  public.cameras,
  public.species,
  public.project_members,
  public.projects,
  public.users,
  public.organizations
CASCADE;

-- 2. Drop custom RPC functions & enum types
DROP FUNCTION IF EXISTS public.delete_folder_cascade_rpc(UUID, UUID);
DROP TYPE IF EXISTS public.location_source;
DROP TYPE IF EXISTS public.sighting_status;
DROP TYPE IF EXISTS public.empty_frame_policy_enum;

-- 3. Remove PostGIS wherever currently installed (`public` or `extensions`)
--    so `public.spatial_ref_sys` is cleanly removed before recreating PostGIS
--    inside the dedicated `extensions` schema.
DROP EXTENSION IF EXISTS postgis CASCADE;

-- 4. Prepare isolated `extensions` schema & reload PostgREST schema cache
CREATE SCHEMA IF NOT EXISTS extensions;
NOTIFY pgrst, 'reload schema';

-- =============================================================================
-- OPTIONAL: Wipe ALL registered login accounts too (Authentication -> Users)
-- Uncomment and run ONLY if you want zero pre-existing user accounts:
--
-- DELETE FROM auth.users;
-- =============================================================================
