-- 011_phase2_upgrades.sql
-- Run in Supabase SQL editor for Phase 2 International Showcase Upgrades

-- 1. Species Taxonomic Hierarchy Columns
ALTER TABLE public.species ADD COLUMN IF NOT EXISTS gbif_taxon_key INTEGER;
ALTER TABLE public.species ADD COLUMN IF NOT EXISTS family TEXT;
ALTER TABLE public.species ADD COLUMN IF NOT EXISTS taxonomic_order TEXT;
ALTER TABLE public.species ADD COLUMN IF NOT EXISTS class_name TEXT;

-- 2. Sightings Sequence & Timestamp Performance Indexes
CREATE INDEX IF NOT EXISTS idx_sightings_camera_timestamp 
  ON public.sightings (camera_id, timestamp);

CREATE INDEX IF NOT EXISTS idx_sightings_project_timestamp 
  ON public.sightings (project_id, timestamp DESC);

CREATE INDEX IF NOT EXISTS idx_sightings_species_timestamp 
  ON public.sightings (species_id, timestamp);
