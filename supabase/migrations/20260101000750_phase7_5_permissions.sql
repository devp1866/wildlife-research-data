-- Migration: Phase 7.5 Fine-Grained Permission System
-- Description: Adds permission_overrides table to allow granular granting/revoking of specific permissions per project member.

CREATE TABLE IF NOT EXISTS public.permission_overrides (
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    permission_key TEXT NOT NULL,
    effect TEXT NOT NULL CHECK (effect IN ('grant', 'revoke')),
    granted_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, user_id, permission_key)
);

-- Note: No RLS is strictly required if accessed entirely via the server-side service role client.
-- However, we can add basic policies if standard RLS is enabled.
ALTER TABLE public.permission_overrides ENABLE ROW LEVEL SECURITY;
