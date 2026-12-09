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

-- 7. Core Relational & Auth Foreign-Key Indexes (consolidated from phase1_performance_indexes.sql)
CREATE INDEX IF NOT EXISTS idx_sightings_project_id        ON public.sightings (project_id);
CREATE INDEX IF NOT EXISTS idx_sightings_status            ON public.sightings (status);
CREATE INDEX IF NOT EXISTS idx_sightings_camera_id         ON public.sightings (camera_id);
CREATE INDEX IF NOT EXISTS idx_sightings_folder_id         ON public.sightings (folder_id);
CREATE INDEX IF NOT EXISTS idx_sightings_created_at        ON public.sightings (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sighting_tags_sighting_id   ON public.sighting_tags (sighting_id);
CREATE INDEX IF NOT EXISTS idx_sighting_tags_tag_id        ON public.sighting_tags (tag_id);
CREATE INDEX IF NOT EXISTS idx_folders_project_id          ON public.folders (project_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent_folder_id    ON public.folders (parent_folder_id);
CREATE INDEX IF NOT EXISTS idx_tags_project_id             ON public.tags (project_id);
CREATE INDEX IF NOT EXISTS idx_cameras_project_id          ON public.cameras (project_id);
CREATE INDEX IF NOT EXISTS idx_documents_project_id        ON public.documents (project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_user_id     ON public.project_members (user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id  ON public.project_members (project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_compound    ON public.project_members (user_id, project_id);
CREATE INDEX IF NOT EXISTS idx_invitations_email           ON public.invitations (email);
CREATE INDEX IF NOT EXISTS idx_invitations_project_id      ON public.invitations (project_id);
CREATE INDEX IF NOT EXISTS idx_invitations_status          ON public.invitations (status);
CREATE INDEX IF NOT EXISTS idx_activity_log_project_id     ON public.activity_log (project_id);
