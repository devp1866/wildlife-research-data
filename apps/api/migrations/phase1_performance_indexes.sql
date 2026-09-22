-- ============================================================
-- Phase 1 Performance Indexes
-- Run this in Supabase: Database → SQL Editor → New query
-- Safe to re-run — all use IF NOT EXISTS
-- ============================================================

-- Set schema explicitly (required in Supabase SQL Editor)
SET search_path TO public;

-- ── Sightings (most queried table) ───────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_sightings_project_id        ON public.sightings(project_id);
CREATE INDEX IF NOT EXISTS idx_sightings_status             ON public.sightings(status);
CREATE INDEX IF NOT EXISTS idx_sightings_project_status    ON public.sightings(project_id, status);
CREATE INDEX IF NOT EXISTS idx_sightings_camera_id          ON public.sightings(camera_id);
CREATE INDEX IF NOT EXISTS idx_sightings_folder_id          ON public.sightings(folder_id);
CREATE INDEX IF NOT EXISTS idx_sightings_created_at         ON public.sightings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_timestamp          ON public.sightings(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_project_timestamp ON public.sightings(project_id, timestamp DESC);

-- ── Sighting Tags ─────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_sighting_tags_sighting_id   ON public.sighting_tags(sighting_id);
CREATE INDEX IF NOT EXISTS idx_sighting_tags_tag_id         ON public.sighting_tags(tag_id);

-- ── Folders ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_folders_project_id           ON public.folders(project_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent_folder_id     ON public.folders(parent_folder_id);

-- ── Tags ──────────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_tags_project_id              ON public.tags(project_id);

-- ── Project Members (checked on every auth request) ──────────────────────────
CREATE INDEX IF NOT EXISTS idx_project_members_user_id      ON public.project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id   ON public.project_members(project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_compound     ON public.project_members(user_id, project_id);

-- ── Invitations ───────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_invitations_email            ON public.invitations(email);
CREATE INDEX IF NOT EXISTS idx_invitations_project_id       ON public.invitations(project_id);
CREATE INDEX IF NOT EXISTS idx_invitations_status           ON public.invitations(status);

-- ── Cameras ───────────────────────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS idx_cameras_project_id           ON public.cameras(project_id);

-- ── Activity Log (optional — only index project_id which is standard) ─────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'activity_log'
  ) THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_activity_log_project_id ON public.activity_log(project_id)';
  END IF;
END;
$$;

-- ── Documents (optional table — skip safely if it doesn't exist) ──────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'documents'
  ) THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_documents_project_id ON public.documents(project_id)';
  END IF;
END;
$$;
