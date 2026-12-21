-- 006_camera_is_demo.sql
-- Phase 6: Camera Management — add is_demo labeling field
-- Run this in the Supabase SQL Editor

-- Add is_demo column to cameras table.
-- This is a labeling-only field. It does NOT change any existing query results
-- unless a query explicitly filters on it. A sighting's demo status is derived
-- through its linked camera's is_demo (single source of truth per Architecture.md §4).
ALTER TABLE public.cameras
  ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;

-- Comment for clarity in the DB schema
COMMENT ON COLUMN public.cameras.is_demo IS
  'Flags a placeholder/demo camera with no real field hardware. '
  'Display a visual badge wherever this camera or its sightings are shown. '
  'Safe to cascade-delete before any real deployment.';
