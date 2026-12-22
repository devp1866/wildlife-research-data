-- supabase/seed.sql
-- Idempotent local development and post-wipe seed:
--   1. Demo organization
--   2. Same 9 flagship sensitive species from migration 20260101001000 section 4
--      (omitting is_sensitive so trg_enforce_species_sensitivity flags them automatically)
--   3. Three additional non-flagship demo species
-- Note: Demo Auth users are created via `scripts/seed-demo.mjs` using the Supabase Admin API.

INSERT INTO public.organizations (name)
SELECT 'Demo Conservation Reserve'
WHERE NOT EXISTS (
  SELECT 1 FROM public.organizations WHERE name = 'Demo Conservation Reserve'
);

-- 9 flagship species matching migration 20260101001000_phase1_upgrades.sql section 4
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

-- Additional non-flagship local demo species
INSERT INTO public.species (common_name, scientific_name, conservation_status)
SELECT v.common_name, v.scientific_name, v.conservation_status
FROM (VALUES
  ('chital', 'Axis axis', 'LC'),
  ('sambar deer', 'Rusa unicolor', 'VU'),
  ('indian peafowl', 'Pavo cristatus', 'LC')
) AS v(common_name, scientific_name, conservation_status)
WHERE NOT EXISTS (
  SELECT 1 FROM public.species s WHERE LOWER(s.common_name) = v.common_name
);
