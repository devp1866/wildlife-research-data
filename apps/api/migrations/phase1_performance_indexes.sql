-- ============================================================
-- Phase 1 Performance Indexes
-- Run this in Supabase SQL Editor: Database → SQL Editor → New query
-- Safe to re-run — all use IF NOT EXISTS
-- ============================================================

-- Sightings: most queried table in the app
CREATE INDEX IF NOT EXISTS idx_sightings_project_id        ON sightings(project_id);
CREATE INDEX IF NOT EXISTS idx_sightings_status             ON sightings(status);
CREATE INDEX IF NOT EXISTS idx_sightings_project_status    ON sightings(project_id, status);
CREATE INDEX IF NOT EXISTS idx_sightings_camera_id          ON sightings(camera_id);
CREATE INDEX IF NOT EXISTS idx_sightings_folder_id          ON sightings(folder_id);
CREATE INDEX IF NOT EXISTS idx_sightings_created_at         ON sightings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_timestamp          ON sightings(timestamp DESC);
-- Compound index for the most common query pattern: project + sort by timestamp
CREATE INDEX IF NOT EXISTS idx_sightings_project_timestamp ON sightings(project_id, timestamp DESC);

-- Sighting tags: used in every tag-filter query
CREATE INDEX IF NOT EXISTS idx_sighting_tags_sighting_id   ON sighting_tags(sighting_id);
CREATE INDEX IF NOT EXISTS idx_sighting_tags_tag_id         ON sighting_tags(tag_id);

-- Folders
CREATE INDEX IF NOT EXISTS idx_folders_project_id           ON folders(project_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent_id            ON folders(parent_id);

-- Tags
CREATE INDEX IF NOT EXISTS idx_tags_project_id              ON tags(project_id);

-- Project membership: checked on every authenticated API request
CREATE INDEX IF NOT EXISTS idx_project_members_user_id      ON project_members(user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id   ON project_members(project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_compound     ON project_members(user_id, project_id);

-- Invitations
CREATE INDEX IF NOT EXISTS idx_invitations_email            ON invitations(email);
CREATE INDEX IF NOT EXISTS idx_invitations_project_id       ON invitations(project_id);
CREATE INDEX IF NOT EXISTS idx_invitations_status           ON invitations(status);

-- Cameras
CREATE INDEX IF NOT EXISTS idx_cameras_project_id           ON cameras(project_id);

-- Activity log (if table exists)
CREATE INDEX IF NOT EXISTS idx_activity_log_project_id     ON activity_log(project_id);
CREATE INDEX IF NOT EXISTS idx_activity_log_created_at     ON activity_log(created_at DESC);
