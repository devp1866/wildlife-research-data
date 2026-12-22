-- Migration: 20260101002100_camera_has_sensitive_species.sql
-- Purpose: Maintain a materialized cameras.has_sensitive_species flag via triggers
-- so getSensitiveCameraIds() avoids full-table scans of public.sightings.

ALTER TABLE public.cameras
  ADD COLUMN IF NOT EXISTS has_sensitive_species boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.recompute_camera_has_sensitive_species(p_camera_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_camera_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.cameras c
  SET has_sensitive_species = EXISTS (
    SELECT 1
    FROM public.sightings s
    LEFT JOIN public.species sp ON sp.id = s.species_id
    WHERE s.camera_id = p_camera_id
      AND (
        COALESCE(sp.is_sensitive, false) = true
        OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
      )
  )
  WHERE c.id = p_camera_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_sightings_sync_camera_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.recompute_camera_has_sensitive_species(OLD.camera_id);
    RETURN OLD;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.camera_id IS DISTINCT FROM NEW.camera_id THEN
      PERFORM public.recompute_camera_has_sensitive_species(OLD.camera_id);
    END IF;
    PERFORM public.recompute_camera_has_sensitive_species(NEW.camera_id);
    RETURN NEW;
  ELSE
    PERFORM public.recompute_camera_has_sensitive_species(NEW.camera_id);
    RETURN NEW;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_sightings_sync_camera_sensitivity ON public.sightings;
CREATE TRIGGER trg_sightings_sync_camera_sensitivity
  AFTER INSERT OR UPDATE OF camera_id, species_id OR DELETE ON public.sightings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sightings_sync_camera_sensitivity();

CREATE OR REPLACE FUNCTION public.trg_species_sync_camera_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cam_id uuid;
BEGIN
  FOR v_cam_id IN
    SELECT DISTINCT s.camera_id
    FROM public.sightings s
    WHERE s.species_id = NEW.id
      AND s.camera_id IS NOT NULL
  LOOP
    PERFORM public.recompute_camera_has_sensitive_species(v_cam_id);
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_species_sync_camera_sensitivity ON public.species;
CREATE TRIGGER trg_species_sync_camera_sensitivity
  AFTER UPDATE OF is_sensitive, conservation_status ON public.species
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_species_sync_camera_sensitivity();

-- Idempotent backfill
UPDATE public.cameras c
SET has_sensitive_species = EXISTS (
  SELECT 1
  FROM public.sightings s
  LEFT JOIN public.species sp ON sp.id = s.species_id
  WHERE s.camera_id = c.id
    AND (
      COALESCE(sp.is_sensitive, false) = true
      OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
    )
);

CREATE INDEX IF NOT EXISTS idx_cameras_project_sensitive
  ON public.cameras (project_id)
  WHERE has_sensitive_species = true;
