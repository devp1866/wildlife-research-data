-- supabase/seed.sql
-- Idempotent local development seed: flagship/sensitive species catalog + default org.
-- Note: Demo Auth users are created via `scripts/seed-demo.mjs` using the Supabase Admin API.

INSERT INTO public.organizations (name)
SELECT 'Demo Conservation Reserve'
WHERE NOT EXISTS (
  SELECT 1 FROM public.organizations WHERE name = 'Demo Conservation Reserve'
);

INSERT INTO public.species (common_name, scientific_name, conservation_status, is_sensitive)
SELECT v.common_name, v.scientific_name, v.conservation_status, v.is_sensitive
FROM (VALUES
  ('tiger', 'Panthera tigris', 'EN', true),
  ('snow leopard', 'Panthera uncia', 'VU', true),
  ('black rhino', 'Diceros bicornis', 'CR', true),
  ('asian elephant', 'Elephas maximus', 'EN', true),
  ('sunda pangolin', 'Manis javanica', 'CR', true),
  ('leopard', 'Panthera pardus', 'VU', true),
  ('lion', 'Panthera leo', 'VU', true),
  ('cheetah', 'Acinonyx jubatus', 'VU', true),
  ('eastern gorilla', 'Gorilla beringei', 'CR', true),
  ('chital', 'Axis axis', 'LC', false),
  ('sambar deer', 'Rusa unicolor', 'VU', true),
  ('indian peafowl', 'Pavo cristatus', 'LC', false)
) AS v(common_name, scientific_name, conservation_status, is_sensitive)
WHERE NOT EXISTS (
  SELECT 1 FROM public.species s WHERE LOWER(s.common_name) = v.common_name
);
