-- 019_timezones.sql
-- Additive, idempotent migration adding IANA timezone fields to projects and cameras.

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS timezone TEXT NOT NULL DEFAULT 'UTC';

-- NULL on cameras means inherit projects.timezone
ALTER TABLE public.cameras
  ADD COLUMN IF NOT EXISTS timezone TEXT;

NOTIFY pgrst, 'reload schema';
