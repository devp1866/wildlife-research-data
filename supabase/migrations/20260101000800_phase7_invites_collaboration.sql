-- Phase 7: Invites & Collaboration Features

-- 1. Create Invitations Table
CREATE TABLE IF NOT EXISTS public.invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'project_lead', 'researcher', 'viewer')),
    invited_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'expired', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    UNIQUE(project_id, email, status) -- Cannot have multiple pending/accepted invites for the same email in a project
);

-- 2. Create Activity Log Table
CREATE TABLE IF NOT EXISTS public.activity_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    action TEXT NOT NULL, -- e.g., 'upload', 'verify', 'edit', 'delete', 'invite'
    target_type TEXT NOT NULL, -- e.g., 'sighting', 'folder', 'document', 'member'
    target_id UUID, -- Optional ID of the affected resource
    timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Create Sighting Comments Table
CREATE TABLE IF NOT EXISTS public.sighting_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Basic RLS setup (similar to existing tables, disabled for direct anon access, relies on API server)
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sighting_comments ENABLE ROW LEVEL SECURITY;
