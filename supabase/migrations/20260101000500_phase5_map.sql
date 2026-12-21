-- 005_phase5_map.sql
-- Phase 5: Map & GIS support
-- Run this in the Supabase SQL Editor

-- 1. Create location_source enum
DO $$
BEGIN
    CREATE TYPE location_source AS ENUM ('camera', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 2. Add location_source column to sightings
ALTER TABLE public.sightings
  ADD COLUMN IF NOT EXISTS location_source location_source;

-- 3. GIST index on sightings.location
--    Required for PostGIS bounding-box queries (&& operator) to stay fast at scale.
--    Without this, bbox queries degrade to sequential scans as data grows.
CREATE INDEX IF NOT EXISTS idx_sightings_location_gist
  ON public.sightings USING GIST (location);

-- 4. GIST index on cameras.location
CREATE INDEX IF NOT EXISTS idx_cameras_location_gist
  ON public.cameras USING GIST (location);

-- 5. Backfill existing sightings that have a location with 'camera' as default
--    (We can't know if they were manual historically, so camera is the safe default)
UPDATE public.sightings
  SET location_source = 'camera'
  WHERE location IS NOT NULL AND location_source IS NULL;
