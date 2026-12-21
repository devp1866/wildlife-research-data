-- 002_core_crud.sql
-- Run this in the Supabase SQL Editor

-- 1. Enable PostGIS extension in dedicated `extensions` schema
-- Installing outside `public` prevents exposing `public.spatial_ref_sys` to PostgREST
-- and satisfies Supabase Security Advisor (`0013_rls_disabled_in_public`).
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

-- 2. Create Enums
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

-- 3. Species Reference Table (Global)
CREATE TABLE IF NOT EXISTS public.species (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    common_name TEXT NOT NULL,
    scientific_name TEXT NOT NULL,
    conservation_status TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Cameras Table (Project-Scoped)
CREATE TABLE IF NOT EXISTS public.cameras (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    location extensions.geography(POINT, 4326),
    install_date TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. Folders Table (Project-Scoped, self-referencing)
CREATE TABLE IF NOT EXISTS public.folders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    parent_folder_id UUID REFERENCES public.folders(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. Tags Table (Project-Scoped)
CREATE TABLE IF NOT EXISTS public.tags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#B5720B', -- Default to accent-amber
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. Sightings Table (Project-Scoped)
CREATE TABLE IF NOT EXISTS public.sightings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
    folder_id UUID REFERENCES public.folders(id) ON DELETE SET NULL,
    species_id UUID REFERENCES public.species(id) ON DELETE SET NULL,
    camera_id UUID REFERENCES public.cameras(id) ON DELETE SET NULL,
    s3_object_key TEXT,
    location extensions.geography(POINT, 4326),
    timestamp TIMESTAMPTZ,
    metadata JSONB DEFAULT '{}'::jsonb,
    status sighting_status NOT NULL DEFAULT 'unprocessed',
    notes TEXT, -- For manual field observations
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Sighting Tags (Many-to-Many Join)
CREATE TABLE IF NOT EXISTS public.sighting_tags (
    sighting_id UUID NOT NULL REFERENCES public.sightings(id) ON DELETE CASCADE,
    tag_id UUID NOT NULL REFERENCES public.tags(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (sighting_id, tag_id)
);

-- Enable RLS
ALTER TABLE public.species ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cameras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tags ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sightings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sighting_tags ENABLE ROW LEVEL SECURITY;

-- Note: We rely on API RBAC middleware for access control, so we leave RLS open for service role only.
