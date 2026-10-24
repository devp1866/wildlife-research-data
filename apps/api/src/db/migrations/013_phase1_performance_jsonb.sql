-- 013_phase1_performance_jsonb.sql
-- High-Performance Database Indexing & Query Acceleration for Phase 1
-- Run this in the Supabase SQL Editor

-- 1. Core Timeline & Explorer Pagination Index
CREATE INDEX IF NOT EXISTS idx_sightings_project_timestamp 
  ON public.sightings (project_id, timestamp DESC);

-- 2. Status Triage & Review Index
CREATE INDEX IF NOT EXISTS idx_sightings_project_status 
  ON public.sightings (project_id, status);

-- 3. Functional Expression Index for Species Classification Confidence Filtering
CREATE INDEX IF NOT EXISTS idx_sightings_confidence 
  ON public.sightings (project_id, ((metadata->'classification'->>'confidence')::float))
  WHERE (metadata->'classification'->>'confidence') IS NOT NULL;

-- 4. Functional Expression Index for Alpha-sorting on Original Filename
CREATE INDEX IF NOT EXISTS idx_sightings_filename 
  ON public.sightings (project_id, (metadata->>'original_filename'))
  WHERE (metadata->>'original_filename') IS NOT NULL;

-- 5. Human Activity Fast Triage Partial Index
CREATE INDEX IF NOT EXISTS idx_sightings_human_activity 
  ON public.sightings (project_id)
  WHERE (metadata->'human_activity') IS NOT NULL;

-- 6. GIN Index for arbitrary JSONB property querying (sequence, tags, EXIF)
CREATE INDEX IF NOT EXISTS idx_sightings_metadata_gin 
  ON public.sightings USING gin (metadata jsonb_path_ops);
