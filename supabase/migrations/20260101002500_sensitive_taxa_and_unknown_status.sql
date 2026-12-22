-- Migration: 20260101002500_sensitive_taxa_and_unknown_status.sql
-- Purpose: Fail closed on cold-start species sensitivity:
--   1. Create public.sensitive_taxa (curated poaching-targeted genera) with RLS enabled.
--   2. Extend public.enforce_species_sensitivity() trigger to flag species whose
--      scientific_name starts with a sensitive_taxa genus (never auto-clearing true,
--      and never persisting is_sensitive = true solely for unknown status NULL/DD/NE).
--   3. Fail closed at read/camera-flag time when conservation_status is NULL, DD, or NE
--      (controlled by session setting app.sensitive_when_status_unknown, default true).
--      When enrichment later sets LC/NT, trg_species_sync_camera_sensitivity recomputes
--      affected cameras back to false.
--   4. Preserve O(1) INSERT/UPDATE/DELETE fast paths from 20260101002400.
--
-- Additive and idempotent; does NOT edit earlier migrations.

-- 1. Curated poaching-targeted genera table (RLS enabled, zero public policies)
CREATE TABLE IF NOT EXISTS public.sensitive_taxa (
  genus text PRIMARY KEY,
  reason text NOT NULL DEFAULT ''
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_sensitive_taxa_lower_genus
  ON public.sensitive_taxa (LOWER(genus));

ALTER TABLE public.sensitive_taxa ENABLE ROW LEVEL SECURITY;

INSERT INTO public.sensitive_taxa (genus, reason)
VALUES
  ('Panthera', 'Big cats targeted for skins, bones, and trophy poaching'),
  ('Acinonyx', 'Cheetah — threatened felid targeted for live trade and persecution'),
  ('Diceros', 'Black rhinoceros — critically targeted for horn poaching'),
  ('Ceratotherium', 'White rhinoceros — targeted for horn poaching'),
  ('Rhinoceros', 'Asian rhinoceros — targeted for horn poaching'),
  ('Dicerorhinus', 'Sumatran rhinoceros — critically endangered horn target'),
  ('Elephas', 'Asian elephant — targeted for ivory and live capture'),
  ('Loxodonta', 'African elephant — targeted for ivory poaching'),
  ('Manis', 'Asian pangolin — heavily trafficked for scales and meat'),
  ('Phataginus', 'African tree pangolin — heavily trafficked for scales and meat'),
  ('Smutsia', 'African ground pangolin — heavily trafficked for scales and meat'),
  ('Gorilla', 'Great ape — threatened by poaching and live capture'),
  ('Pan', 'Chimpanzee and bonobo — threatened by poaching and live capture'),
  ('Pongo', 'Orangutan — threatened by poaching and live capture')
ON CONFLICT (genus) DO NOTHING;

-- 2. Session-level helper mirroring env SENSITIVE_WHEN_STATUS_UNKNOWN (default true)
CREATE OR REPLACE FUNCTION public.sensitive_when_status_unknown_enabled()
RETURNS boolean
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
  v_raw text;
BEGIN
  v_raw := LOWER(BTRIM(COALESCE(current_setting('app.sensitive_when_status_unknown', true), '')));
  IF v_raw IN ('false', '0', 'off', 'no') THEN
    RETURN false;
  END IF;
  RETURN true;
END;
$$;

-- 3. Unified sensitivity predicate used by camera recompute & sighting triggers.
--    Note: only call for an actual species row (species_id IS NOT NULL).
CREATE OR REPLACE FUNCTION public.is_species_row_sensitive(
  p_is_sensitive boolean,
  p_status text,
  p_scientific_name text,
  p_unknown_is_sensitive boolean DEFAULT true
)
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT (
    COALESCE(p_is_sensitive, false) = true
    OR UPPER(BTRIM(COALESCE(p_status, ''))) IN ('CR', 'EN', 'VU')
    OR (
      COALESCE(p_unknown_is_sensitive, true) = true
      AND UPPER(BTRIM(COALESCE(p_status, ''))) IN ('', 'DD', 'NE')
    )
    OR EXISTS (
      SELECT 1
      FROM public.sensitive_taxa st
      WHERE LOWER(st.genus) = LOWER(split_part(BTRIM(COALESCE(p_scientific_name, '')), ' ', 1))
        AND BTRIM(COALESCE(p_scientific_name, '')) <> ''
    )
  );
$$;

-- 4. Extend BEFORE INSERT OR UPDATE trigger on public.species:
--    Persists is_sensitive = true for CR/EN/VU OR sensitive_taxa genus match.
--    NEVER auto-clears true back to false.
--    NEVER persists is_sensitive = true solely because status is NULL/DD/NE.
CREATE OR REPLACE FUNCTION public.enforce_species_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_status text := UPPER(BTRIM(COALESCE(NEW.conservation_status, '')));
  v_genus text := split_part(BTRIM(COALESCE(NEW.scientific_name, '')), ' ', 1);
BEGIN
  IF v_status IN ('CR', 'EN', 'VU') THEN
    NEW.is_sensitive := true;
  ELSIF v_genus <> '' AND EXISTS (
    SELECT 1
    FROM public.sensitive_taxa st
    WHERE LOWER(st.genus) = LOWER(v_genus)
  ) THEN
    NEW.is_sensitive := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_species_sensitivity ON public.species;
CREATE TRIGGER trg_enforce_species_sensitivity
  BEFORE INSERT OR UPDATE OF conservation_status, scientific_name ON public.species
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_species_sensitivity();

-- Idempotent backfill for existing species matching CR/EN/VU or sensitive_taxa
UPDATE public.species sp
SET is_sensitive = true
WHERE sp.is_sensitive = false
  AND (
    UPPER(BTRIM(COALESCE(sp.conservation_status, ''))) IN ('CR', 'EN', 'VU')
    OR (
      BTRIM(COALESCE(sp.scientific_name, '')) <> ''
      AND EXISTS (
        SELECT 1
        FROM public.sensitive_taxa st
        WHERE LOWER(st.genus) = LOWER(split_part(BTRIM(sp.scientific_name), ' ', 1))
      )
    )
  );

-- 5. Update camera recompute function to fail closed on unknown species status
CREATE OR REPLACE FUNCTION public.recompute_camera_has_sensitive_species(p_camera_id uuid)
RETURNS void
LANGUAGE plpgsql
AS $$
DECLARE
  v_unknown_sensitive boolean := public.sensitive_when_status_unknown_enabled();
BEGIN
  IF p_camera_id IS NULL THEN
    RETURN;
  END IF;

  UPDATE public.cameras c
  SET has_sensitive_species = EXISTS (
    SELECT 1
    FROM public.sightings s
    JOIN public.species sp ON sp.id = s.species_id
    WHERE s.camera_id = p_camera_id
      AND public.is_species_row_sensitive(
        sp.is_sensitive,
        sp.conservation_status,
        sp.scientific_name,
        v_unknown_sensitive
      )
  )
  WHERE c.id = p_camera_id;
END;
$$;

-- 6. Preserve O(1) INSERT/UPDATE/DELETE fast paths while respecting sensitive_taxa & unknown status
CREATE OR REPLACE FUNCTION public.trg_sightings_sync_camera_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_old_sensitive boolean := false;
  v_new_sensitive boolean := false;
  v_cam_flagged boolean := false;
  v_unknown_sensitive boolean := public.sensitive_when_status_unknown_enabled();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.camera_id IS NOT NULL AND NEW.species_id IS NOT NULL THEN
      SELECT public.is_species_row_sensitive(
        sp.is_sensitive,
        sp.conservation_status,
        sp.scientific_name,
        v_unknown_sensitive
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
        SELECT public.is_species_row_sensitive(
          sp.is_sensitive,
          sp.conservation_status,
          sp.scientific_name,
          v_unknown_sensitive
        )
        INTO v_old_sensitive
        FROM public.species sp
        WHERE sp.id = OLD.species_id;
      END IF;

      IF NEW.species_id IS NOT NULL THEN
        SELECT public.is_species_row_sensitive(
          sp.is_sensitive,
          sp.conservation_status,
          sp.scientific_name,
          v_unknown_sensitive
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
      SELECT public.is_species_row_sensitive(
        sp.is_sensitive,
        sp.conservation_status,
        sp.scientific_name,
        v_unknown_sensitive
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

-- 7. Recompute affected cameras when species status, scientific_name, or is_sensitive changes
CREATE OR REPLACE FUNCTION public.trg_species_sync_camera_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_cam_id uuid;
  v_unknown_sensitive boolean := public.sensitive_when_status_unknown_enabled();
  v_old_sensitive boolean := public.is_species_row_sensitive(
    OLD.is_sensitive, OLD.conservation_status, OLD.scientific_name, v_unknown_sensitive
  );
  v_new_sensitive boolean := public.is_species_row_sensitive(
    NEW.is_sensitive, NEW.conservation_status, NEW.scientific_name, v_unknown_sensitive
  );
BEGIN
  IF v_old_sensitive IS NOT DISTINCT FROM v_new_sensitive THEN
    RETURN NEW;
  END IF;

  IF v_new_sensitive = true THEN
    UPDATE public.cameras c
    SET has_sensitive_species = true
    WHERE c.has_sensitive_species = false
      AND EXISTS (
        SELECT 1 FROM public.sightings s
        WHERE s.camera_id = c.id AND s.species_id = NEW.id
      );
  ELSE
    FOR v_cam_id IN
      SELECT DISTINCT s.camera_id
      FROM public.sightings s
      WHERE s.species_id = NEW.id
        AND s.camera_id IS NOT NULL
    LOOP
      PERFORM public.recompute_camera_has_sensitive_species(v_cam_id);
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_species_sync_camera_sensitivity ON public.species;
CREATE TRIGGER trg_species_sync_camera_sensitivity
  AFTER UPDATE OF is_sensitive, conservation_status, scientific_name ON public.species
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_species_sync_camera_sensitivity();

-- Idempotent backfill of camera flags under fail-closed unknown-status semantics
UPDATE public.cameras c
SET has_sensitive_species = EXISTS (
  SELECT 1
  FROM public.sightings s
  JOIN public.species sp ON sp.id = s.species_id
  WHERE s.camera_id = c.id
    AND public.is_species_row_sensitive(
      sp.is_sensitive,
      sp.conservation_status,
      sp.scientific_name,
      public.sensitive_when_status_unknown_enabled()
    )
);
