-- =============================================================================
-- Wildlife Research Platform — Fresh Hardened Database Setup (Consolidated)
-- =============================================================================
-- Consolidates migrations 001 through 015 + performance indexes with all
-- Supabase Security Advisor & production hardening best practices built in:
--   - PostGIS installed in `extensions` schema (clears `spatial_ref_sys` lint)
--   - RLS enabled on all 18 `public.*` tables (API accesses via `service_role`)
--   - `delete_folder_cascade_rpc` pinned with `SET search_path = public, pg_temp`
--     and `EXECUTE` restricted exclusively to `service_role`
--   - Consistent `ON DELETE SET NULL` on `sightings.verified_by` for GDPR erasure
--   - Realtime replication (`supabase_realtime`) + `REPLICA IDENTITY FULL` on `sightings`
--   - Idempotent enums, unique indexes, GIST spatial indexes, JSONB/GIN indexes,
--     and IUCN Red List starter species seed
-- =============================================================================

-- 1. Extensions & Search Path
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

SET search_path TO public, extensions;

-- 2. Custom Enum Types
DO $$
BEGIN
    CREATE TYPE empty_frame_policy_enum AS ENUM ('keep', 'discard');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE TYPE sighting_status AS ENUM (
        'unprocessed',
        'processing',
        'empty',
        'needs_review',
        'auto_tagged',
        'ml_failed',
        'verified'
    );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
    CREATE TYPE location_source AS ENUM ('camera', 'manual');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- 3. Core Tables (Organizations, Users, Projects, RBAC Members & Overrides)
CREATE TABLE IF NOT EXISTS public.organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.users (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    full_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.projects (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    org_id UUID NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    empty_frame_policy empty_frame_policy_enum NOT NULL DEFAULT 'keep',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.project_members (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('admin', 'project_lead', 'researcher', 'viewer')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (project_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.permission_overrides (
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    permission_key TEXT NOT NULL,
    effect TEXT NOT NULL CHECK (effect IN ('grant', 'revoke')),
    granted_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (project_id, user_id, permission_key)
);

-- 4. Species Catalog (Taxonomic & IUCN Metadata)
CREATE TABLE IF NOT EXISTS public.species (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    common_name TEXT NOT NULL,
    scientific_name TEXT NOT NULL,
    conservation_status TEXT,
    gbif_taxon_key INTEGER,
    family TEXT,
    taxonomic_order TEXT,
    class_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Cameras, Folders, Tags & Sightings
CREATE TABLE IF NOT EXISTS public.cameras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    location extensions.geography(POINT, 4326),
    install_date TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    last_serviced_at TIMESTAMPTZ DEFAULT now(),
    battery_install_date TIMESTAMPTZ DEFAULT now(),
    battery_type TEXT DEFAULT 'Lithium',
    sd_card_capacity_gb INTEGER DEFAULT 32,
    maintenance_interval_days INTEGER DEFAULT 60,
    hardware_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.folders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    parent_folder_id UUID REFERENCES public.folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#B5720B',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT tags_project_name_key UNIQUE (project_id, name)
);

CREATE TABLE IF NOT EXISTS public.sightings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    folder_id UUID REFERENCES public.folders(id) ON DELETE SET NULL,
    species_id UUID REFERENCES public.species(id) ON DELETE SET NULL,
    camera_id UUID REFERENCES public.cameras(id) ON DELETE SET NULL,
    s3_object_key TEXT,
    location extensions.geography(POINT, 4326),
    location_source location_source,
    timestamp TIMESTAMPTZ,
    metadata JSONB DEFAULT '{}'::jsonb,
    status sighting_status NOT NULL DEFAULT 'unprocessed',
    notes TEXT,
    verified_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    verified_at TIMESTAMPTZ,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sighting_tags (
    sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (sighting_id, tag_id)
);

-- 6. Documents & Collaboration / Invitations / Comments / Audit Tables
CREATE TABLE IF NOT EXISTS public.documents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    folder_id UUID REFERENCES public.folders(id) ON DELETE SET NULL,
    s3_object_key TEXT NOT NULL,
    filename TEXT NOT NULL,
    file_type TEXT NOT NULL,
    file_size INTEGER NOT NULL,
    uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.document_tags (
    document_id UUID NOT NULL REFERENCES public.documents(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (document_id, tag_id)
);

CREATE TABLE IF NOT EXISTS public.invitations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    email TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'project_lead', 'researcher', 'viewer')),
    invited_by UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'rejected', 'expired', 'revoked')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    UNIQUE (project_id, email, status)
);

CREATE TABLE IF NOT EXISTS public.activity_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id UUID,
    timestamp TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sighting_comments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    body TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.camera_maintenance_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    camera_id UUID NOT NULL REFERENCES public.cameras(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    performed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    performed_by_name TEXT,
    performed_at TIMESTAMPTZ DEFAULT now(),
    action_type TEXT NOT NULL,
    battery_level_before INTEGER,
    battery_type TEXT,
    sd_card_status TEXT,
    notes TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.sighting_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    user_email TEXT,
    action TEXT NOT NULL,
    previous_state JSONB,
    new_state JSONB,
    reason TEXT,
    timestamp TIMESTAMPTZ DEFAULT now()
);

-- 7. Unique & Performance Indexes
CREATE UNIQUE INDEX IF NOT EXISTS folders_unique_root_name
    ON public.folders (project_id, name) WHERE parent_folder_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS folders_unique_child_name
    ON public.folders (project_id, parent_folder_id, name) WHERE parent_folder_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_folders_project_id         ON public.folders (project_id);
CREATE INDEX IF NOT EXISTS idx_folders_parent_folder_id   ON public.folders (parent_folder_id);
CREATE INDEX IF NOT EXISTS idx_tags_project_id            ON public.tags (project_id);
CREATE INDEX IF NOT EXISTS idx_documents_project_id       ON public.documents (project_id);

CREATE INDEX IF NOT EXISTS idx_project_members_user_id    ON public.project_members (user_id);
CREATE INDEX IF NOT EXISTS idx_project_members_project_id ON public.project_members (project_id);
CREATE INDEX IF NOT EXISTS idx_project_members_compound   ON public.project_members (user_id, project_id);

CREATE INDEX IF NOT EXISTS idx_invitations_email          ON public.invitations (email);
CREATE INDEX IF NOT EXISTS idx_invitations_project_id     ON public.invitations (project_id);
CREATE INDEX IF NOT EXISTS idx_invitations_status         ON public.invitations (status);
CREATE INDEX IF NOT EXISTS idx_activity_log_project_id    ON public.activity_log (project_id);

CREATE INDEX IF NOT EXISTS idx_species_conservation_status ON public.species (conservation_status);

CREATE INDEX IF NOT EXISTS idx_cameras_project_id         ON public.cameras (project_id);
CREATE INDEX IF NOT EXISTS idx_cameras_location_gist      ON public.cameras USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_sightings_project_id        ON public.sightings (project_id);
CREATE INDEX IF NOT EXISTS idx_sightings_status            ON public.sightings (status);
CREATE INDEX IF NOT EXISTS idx_sightings_project_status    ON public.sightings (project_id, status);
CREATE INDEX IF NOT EXISTS idx_sightings_camera_id         ON public.sightings (camera_id);
CREATE INDEX IF NOT EXISTS idx_sightings_folder_id         ON public.sightings (folder_id);
CREATE INDEX IF NOT EXISTS idx_sightings_created_at        ON public.sightings (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_timestamp         ON public.sightings (timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_project_timestamp ON public.sightings (project_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_sightings_camera_timestamp  ON public.sightings (camera_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_sightings_species_timestamp ON public.sightings (species_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_sightings_location_gist     ON public.sightings USING GIST (location);

CREATE INDEX IF NOT EXISTS idx_sighting_tags_sighting_id   ON public.sighting_tags (sighting_id);
CREATE INDEX IF NOT EXISTS idx_sighting_tags_tag_id        ON public.sighting_tags (tag_id);

CREATE INDEX IF NOT EXISTS idx_sightings_confidence
    ON public.sightings (project_id, ((metadata->'classification'->>'confidence')::float))
    WHERE (metadata->'classification'->>'confidence') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sightings_filename
    ON public.sightings (project_id, (metadata->>'original_filename'))
    WHERE (metadata->>'original_filename') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sightings_human_activity
    ON public.sightings (project_id)
    WHERE (metadata->'human_activity') IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sightings_metadata_gin
    ON public.sightings USING gin (metadata jsonb_path_ops);

CREATE INDEX IF NOT EXISTS idx_camera_maintenance_camera_date
    ON public.camera_maintenance_logs (camera_id, performed_at DESC);
CREATE INDEX IF NOT EXISTS idx_camera_maintenance_project_date
    ON public.camera_maintenance_logs (project_id, performed_at DESC);

CREATE INDEX IF NOT EXISTS idx_sighting_audit_sighting_timestamp
    ON public.sighting_audit_logs (sighting_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_sighting_audit_project_timestamp
    ON public.sighting_audit_logs (project_id, timestamp DESC);

-- 8. Transactional RPC for Cascade Folder Delete (Security Advisor Hardened)
CREATE OR REPLACE FUNCTION public.delete_folder_cascade_rpc(p_folder_id UUID, p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_sighting_ids UUID[];
    v_deleted_count INT := 0;
BEGIN
    WITH RECURSIVE folder_tree AS (
        SELECT id FROM public.folders WHERE id = p_folder_id AND project_id = p_project_id
        UNION ALL
        SELECT f.id FROM public.folders f
        INNER JOIN folder_tree ft ON f.parent_folder_id = ft.id
        WHERE f.project_id = p_project_id
    )
    SELECT array_agg(id) INTO v_sighting_ids
    FROM public.sightings
    WHERE folder_id IN (SELECT id FROM folder_tree) AND project_id = p_project_id;

    IF v_sighting_ids IS NOT NULL THEN
        DELETE FROM public.sightings WHERE id = ANY(v_sighting_ids);
        v_deleted_count := array_length(v_sighting_ids, 1);
    END IF;

    DELETE FROM public.folders WHERE id = p_folder_id AND project_id = p_project_id;

    RETURN jsonb_build_object('success', true, 'deleted_count', v_deleted_count);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_folder_cascade_rpc(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_folder_cascade_rpc(UUID, UUID) TO service_role;

-- Lock down Supabase's built-in `rls_auto_enable()` event trigger helper (if present)
-- so `anon`/`authenticated` roles cannot invoke it via `/rest/v1/rpc/rls_auto_enable`
-- (`0028` / `0029` Security Advisor warnings). Event triggers continue running at system level.
DO $$
BEGIN
    IF to_regprocedure('public.rls_auto_enable()') IS NOT NULL THEN
        EXECUTE 'REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated';
    END IF;
EXCEPTION WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipped REVOKE on public.rls_auto_enable(): insufficient privileges.';
END $$;

-- 9. Enable Row Level Security (RLS) on All Application Tables
--    Zero public policies = direct anon/authenticated PostgREST access blocked;
--    Express API accesses tables exclusively via service_role after JWT + RBAC checks.
ALTER TABLE public.organizations            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.users                    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.projects                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permission_overrides     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.species                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cameras                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folders                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags                     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sightings                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sighting_tags            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documents                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_tags            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_log             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sighting_comments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.camera_maintenance_logs  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sighting_audit_logs      ENABLE ROW LEVEL SECURITY;

-- 10. Realtime Setup on `public.sightings`
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'sightings'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.sightings;
    END IF;
END $$;

ALTER TABLE public.sightings REPLICA IDENTITY FULL;

-- 11. Flagship & Sensitive Species Seed (Idempotent)
INSERT INTO public.species (common_name, scientific_name, conservation_status)
SELECT v.common_name, v.scientific_name, v.conservation_status
FROM (VALUES
    ('tiger', 'Panthera tigris', 'EN'),
    ('snow leopard', 'Panthera uncia', 'VU'),
    ('black rhino', 'Diceros bicornis', 'CR'),
    ('asian elephant', 'Elephas maximus', 'EN'),
    ('sunda pangolin', 'Manis javanica', 'CR'),
    ('leopard', 'Panthera pardus', 'VU'),
    ('lion', 'Panthera leo', 'VU'),
    ('cheetah', 'Acinonyx jubatus', 'VU'),
    ('eastern gorilla', 'Gorilla beringei', 'CR')
) AS v(common_name, scientific_name, conservation_status)
WHERE NOT EXISTS (
    SELECT 1 FROM public.species s WHERE LOWER(s.common_name) = v.common_name
);

NOTIFY pgrst, 'reload schema';
