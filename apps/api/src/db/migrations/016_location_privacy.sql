-- 016_location_privacy.sql
-- Additive, idempotent migration for data-driven sensitive species location privacy.

ALTER TABLE public.species
  ADD COLUMN IF NOT EXISTS is_sensitive BOOLEAN NOT NULL DEFAULT false;

-- Default sensitive = true for IUCN Critically Endangered (CR), Endangered (EN), and Vulnerable (VU)
UPDATE public.species
  SET is_sensitive = true
  WHERE UPPER(COALESCE(conservation_status, '')) IN ('CR', 'EN', 'VU')
    AND is_sensitive = false;

-- Per-project sensitive species override list:
-- { "include_species_ids": ["uuid", ...], "exclude_species_ids": ["uuid", ...] }
ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS sensitive_species_overrides JSONB
  NOT NULL DEFAULT '{"include_species_ids": [], "exclude_species_ids": []}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_species_is_sensitive
  ON public.species (is_sensitive)
  WHERE is_sensitive = true;

NOTIFY pgrst, 'reload schema';
