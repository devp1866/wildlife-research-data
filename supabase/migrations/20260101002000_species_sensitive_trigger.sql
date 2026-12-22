-- Migration: 20260101002000_species_sensitive_trigger.sql
-- Purpose: Guarantee species.is_sensitive is automatically set to true whenever
-- a species is inserted or its conservation_status is updated to CR, EN, or VU.
-- Never flips is_sensitive from true back to false automatically.

ALTER TABLE public.species
  ADD COLUMN IF NOT EXISTS is_sensitive boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.enforce_species_sensitivity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF UPPER(BTRIM(COALESCE(NEW.conservation_status, ''))) IN ('CR', 'EN', 'VU') THEN
    NEW.is_sensitive := true;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_species_sensitivity ON public.species;
CREATE TRIGGER trg_enforce_species_sensitivity
  BEFORE INSERT OR UPDATE OF conservation_status ON public.species
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_species_sensitivity();

-- Idempotent backfill for any existing CR/EN/VU rows not yet flagged sensitive.
UPDATE public.species
SET is_sensitive = true
WHERE is_sensitive = false
  AND UPPER(BTRIM(COALESCE(conservation_status, ''))) IN ('CR', 'EN', 'VU');
