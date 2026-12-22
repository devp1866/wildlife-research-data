-- Migration: 20260101002400_camera_trigger_update_delete_perf.sql
-- Purpose: Eliminate unnecessary full-camera EXISTS scans on UPDATE and DELETE
--          in public.trg_sightings_sync_camera_sensitivity().
--
-- Worker classification updates sightings one row at a time via:
--   UPDATE sightings SET species_id = ... WHERE id = ...
-- Previously, every UPDATE unconditionally called recompute_camera_has_sensitive_species(),
-- making bulk ML classification O(N^2) on cameras without sensitive species.
--
-- Fast-path rules:
--   - INSERT: PK lookup NEW.species_id; if sensitive, set flag true (guarded WHERE has_sensitive_species = false).
--   - UPDATE:
--       * If camera_id changed: recompute both OLD.camera_id and NEW.camera_id.
--       * Else if species_id changed: PK-lookup OLD and NEW species once each.
--         - If NEW species is sensitive: set flag true (guarded WHERE has_sensitive_species = false).
--         - Else if OLD species was sensitive: recompute ONLY if camera flag is currently true.
--         - Otherwise (non-sensitive -> non-sensitive, or NULL -> non-sensitive): zero scan.
--   - DELETE: PK-lookup OLD.species_id; recompute ONLY if OLD species was sensitive
--             and camera flag is currently true.
--
-- Additive and idempotent; does NOT modify migrations 20260101002100 or 20260101002200.

CREATE OR REPLACE FUNCTION public.trg_sightings_sync_camera_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_sensitive boolean := false;
  v_new_sensitive boolean := false;
  v_cam_flagged boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.camera_id IS NOT NULL AND NEW.species_id IS NOT NULL THEN
      SELECT (
        COALESCE(sp.is_sensitive, false) = true
        OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
      )
      INTO v_new_sensitive
      FROM public.species sp
      WHERE sp.id = NEW.species_id;

      IF COALESCE(v_new_sensitive, false) = true THEN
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
      PERFORM public.recompute_camera_has_sensitive_species(NEW.camera_id);
    ELSIF NEW.camera_id IS NOT NULL AND OLD.species_id IS DISTINCT FROM NEW.species_id THEN
      IF OLD.species_id IS NOT NULL THEN
        SELECT (
          COALESCE(sp.is_sensitive, false) = true
          OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
        )
        INTO v_old_sensitive
        FROM public.species sp
        WHERE sp.id = OLD.species_id;
      END IF;

      IF NEW.species_id IS NOT NULL THEN
        SELECT (
          COALESCE(sp.is_sensitive, false) = true
          OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
        )
        INTO v_new_sensitive
        FROM public.species sp
        WHERE sp.id = NEW.species_id;
      END IF;

      IF COALESCE(v_new_sensitive, false) = true THEN
        UPDATE public.cameras
        SET has_sensitive_species = true
        WHERE id = NEW.camera_id
          AND has_sensitive_species = false;
      ELSIF COALESCE(v_old_sensitive, false) = true THEN
        SELECT c.has_sensitive_species
        INTO v_cam_flagged
        FROM public.cameras c
        WHERE c.id = NEW.camera_id;

        IF COALESCE(v_cam_flagged, false) = true THEN
          PERFORM public.recompute_camera_has_sensitive_species(NEW.camera_id);
        END IF;
      END IF;
    END IF;
    RETURN NEW;

  ELSE
    -- DELETE
    IF OLD.camera_id IS NOT NULL AND OLD.species_id IS NOT NULL THEN
      SELECT (
        COALESCE(sp.is_sensitive, false) = true
        OR UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
      )
      INTO v_old_sensitive
      FROM public.species sp
      WHERE sp.id = OLD.species_id;

      IF COALESCE(v_old_sensitive, false) = true THEN
        SELECT c.has_sensitive_species
        INTO v_cam_flagged
        FROM public.cameras c
        WHERE c.id = OLD.camera_id;

        IF COALESCE(v_cam_flagged, false) = true THEN
          PERFORM public.recompute_camera_has_sensitive_species(OLD.camera_id);
        END IF;
      END IF;
    END IF;
    RETURN OLD;
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trg_sightings_sync_camera_sensitivity ON public.sightings;
CREATE TRIGGER trg_sightings_sync_camera_sensitivity
  AFTER INSERT OR UPDATE OF camera_id, species_id OR DELETE ON public.sightings
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_sightings_sync_camera_sensitivity();
