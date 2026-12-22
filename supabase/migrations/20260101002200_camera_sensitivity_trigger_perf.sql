-- Migration: 20260101002200_camera_sensitivity_trigger_perf.sql
-- Purpose: Eliminate per-INSERT full-camera EXISTS scan on public.sightings.
--   - On INSERT: only mark cameras.has_sensitive_species = true when the new
--     row's species is sensitive (single PK lookup + conditional UPDATE, O(1)).
--   - On DELETE or UPDATE OF camera_id, species_id: run full recompute using
--     the new covering index sightings(camera_id, species_id).
-- Additive and idempotent; does NOT edit 20260101002100.

CREATE INDEX IF NOT EXISTS idx_sightings_camera_species
  ON public.sightings (camera_id, species_id);

CREATE OR REPLACE FUNCTION public.trg_sightings_sync_camera_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_is_sensitive boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.camera_id IS NOT NULL AND NEW.species_id IS NOT NULL THEN
      SELECT (
        COALESCE(sp.is_sensitive, false) = true
        OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
      )
      INTO v_is_sensitive
      FROM public.species sp
      WHERE sp.id = NEW.species_id;

      IF COALESCE(v_is_sensitive, false) = true THEN
        UPDATE public.cameras
        SET has_sensitive_species = true
        WHERE id = NEW.camera_id
          AND has_sensitive_species = false;
      END IF;
    END IF;
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF OLD.camera_id IS DISTINCT FROM NEW.camera_id THEN
      PERFORM public.recompute_camera_has_sensitive_species(OLD.camera_id);
    END IF;
    PERFORM public.recompute_camera_has_sensitive_species(NEW.camera_id);
    RETURN NEW;
  ELSE
    PERFORM public.recompute_camera_has_sensitive_species(OLD.camera_id);
    RETURN OLD;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_sightings_sync_camera_sensitivity ON public.sightings;
CREATE TRIGGER trg_sightings_sync_camera_sensitivity
  AFTER INSERT OR UPDATE OF camera_id, species_id OR DELETE ON public.sightings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sightings_sync_camera_sensitivity();
