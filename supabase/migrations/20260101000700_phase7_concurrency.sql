-- 007_phase7_concurrency.sql
-- Run this in the Supabase SQL Editor

-- 1. Add Optimistic Concurrency Token (version)
ALTER TABLE public.sightings ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.folders ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE public.tags ADD COLUMN IF NOT EXISTS version INTEGER NOT NULL DEFAULT 1;

-- 2. Add Unique Constraints for Folders and Tags
-- For Tags: A tag name must be unique within a project
ALTER TABLE public.tags DROP CONSTRAINT IF EXISTS tags_project_name_key;
ALTER TABLE public.tags ADD CONSTRAINT tags_project_name_key UNIQUE (project_id, name);

-- For Folders: A folder name must be unique within its parent folder in a project.
-- Since parent_folder_id can be NULL, we need two separate unique indexes in Postgres to enforce this correctly.
DROP INDEX IF EXISTS folders_unique_root_name;
CREATE UNIQUE INDEX folders_unique_root_name ON public.folders (project_id, name) WHERE parent_folder_id IS NULL;

DROP INDEX IF EXISTS folders_unique_child_name;
CREATE UNIQUE INDEX folders_unique_child_name ON public.folders (project_id, parent_folder_id, name) WHERE parent_folder_id IS NOT NULL;

-- 3. RPC for Transactional Folder Cascade Delete
-- Wraps DB deletion of a folder (and its sightings/sub-folders) in a real transaction.
-- Pinned search_path prevents search_path hijacking (`0011_function_search_path_mutable`),
-- and EXECUTE is restricted strictly to `service_role` (called via Express API after RBAC check).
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
    -- This function deletes a folder, all its sub-folders, and all sightings in those folders.
    -- The app will handle S3 deletion using the returned sighting S3 keys.
    
    -- Recursive CTE to find all sub-folders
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
    
    -- Delete sightings (the folder ON DELETE CASCADE won't delete sightings since it's SET NULL)
    IF v_sighting_ids IS NOT NULL THEN
        DELETE FROM public.sightings WHERE id = ANY(v_sighting_ids);
        v_deleted_count := array_length(v_sighting_ids, 1);
    END IF;
    
    -- Delete the root folder (sub-folders will cascade since parent_folder_id is ON DELETE CASCADE)
    DELETE FROM public.folders WHERE id = p_folder_id AND project_id = p_project_id;
    
    RETURN jsonb_build_object('success', true, 'deleted_count', v_deleted_count);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_folder_cascade_rpc(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_folder_cascade_rpc(UUID, UUID) TO service_role;
