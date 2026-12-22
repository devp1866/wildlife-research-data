-- pgTAP test suite covering migration 20260101002500:
--   - public.sensitive_taxa exists with RLS enabled and all required genera seeded
--   - 'Panthera pardus melas' with NULL status auto-flags is_sensitive = true via genus list
--   - non-listed genus with NULL/DD/NE status does NOT persist is_sensitive = true,
--     yet flips cameras.has_sensitive_species = true (fail closed)
--   - enriching that species to LC recomputes cameras.has_sensitive_species back to false
--   - app.sensitive_when_status_unknown = 'false' disables unknown-status fail-closed
--   - all 9 flagship species from seed.sql are flagged is_sensitive = true
BEGIN;

SELECT plan(10);

SELECT is(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'sensitive_taxa'),
  true,
  'public.sensitive_taxa has RLS enabled'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.sensitive_taxa WHERE genus IN (
    'Panthera', 'Acinonyx', 'Diceros', 'Ceratotherium', 'Rhinoceros',
    'Dicerorhinus', 'Elephas', 'Loxodonta', 'Manis', 'Phataginus',
    'Smutsia', 'Gorilla', 'Pan', 'Pongo'
  )),
  14,
  'All 14 required poaching-targeted genera exist in public.sensitive_taxa'
);

INSERT INTO public.organizations (id, name)
VALUES ('10000000-0000-4000-8000-0000000000c1', 'Taxa Org');
INSERT INTO public.projects (id, org_id, name)
VALUES ('20000000-0000-4000-8000-0000000000c1', '10000000-0000-4000-8000-0000000000c1', 'Taxa Project');
INSERT INTO public.cameras (id, project_id, name)
VALUES ('30000000-0000-4000-8000-0000000000c1', '20000000-0000-4000-8000-0000000000c1', 'CAM-TAXA-01');

-- 1. Genus match with NULL status persists is_sensitive = true
INSERT INTO public.species (id, common_name, scientific_name, conservation_status)
VALUES ('40000000-0000-4000-8000-0000000000f1', 'javan leopard melas test', 'Panthera pardus melas', NULL);

SELECT is(
  (SELECT is_sensitive FROM public.species WHERE id = '40000000-0000-4000-8000-0000000000f1'),
  true,
  'Panthera pardus melas with NULL status auto-sets is_sensitive = true via sensitive_taxa'
);

-- 2. Updating scientific_name to a sensitive genus also flags is_sensitive = true
INSERT INTO public.species (id, common_name, scientific_name, conservation_status)
VALUES ('40000000-0000-4000-8000-0000000000f2', 'renamed pangolin test', 'Unknown sp.', 'LC');
UPDATE public.species SET scientific_name = 'smutsia temminckii' WHERE id = '40000000-0000-4000-8000-0000000000f2';

SELECT is(
  (SELECT is_sensitive FROM public.species WHERE id = '40000000-0000-4000-8000-0000000000f2'),
  true,
  'Case-insensitive scientific_name update to sensitive_taxa genus sets is_sensitive = true'
);

-- 3. Non-listed genus with NULL status does NOT persist is_sensitive = true, yet fails closed on camera
INSERT INTO public.species (id, common_name, scientific_name, conservation_status)
VALUES ('40000000-0000-4000-8000-0000000000f3', 'mystery antelope test', 'Antilope mysterius', NULL);

SELECT is(
  (SELECT is_sensitive FROM public.species WHERE id = '40000000-0000-4000-8000-0000000000f3'),
  false,
  'Unknown-status non-listed species does NOT persist is_sensitive = true'
);

INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
VALUES ('50000000-0000-4000-8000-0000000000f3', '20000000-0000-4000-8000-0000000000c1', '30000000-0000-4000-8000-0000000000c1', '40000000-0000-4000-8000-0000000000f3', 'p/unk.jpg', 'auto_tagged');

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000c1'),
  true,
  'Unknown-status species sighting fails closed and sets cameras.has_sensitive_species = true'
);

-- 4. Enriching NULL -> LC recomputes camera flag back to false
UPDATE public.species SET conservation_status = 'LC' WHERE id = '40000000-0000-4000-8000-0000000000f3';

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000c1'),
  false,
  'Enriching unknown-status species to LC clears cameras.has_sensitive_species back to false'
);

-- 5. DD status fails closed when setting is default true, and stays false when disabled
UPDATE public.species SET conservation_status = 'DD' WHERE id = '40000000-0000-4000-8000-0000000000f3';
SELECT is(
  public.is_species_row_sensitive(false, 'DD', 'Antilope mysterius', true),
  true,
  'DD status fails closed when unknown-status sensitivity is enabled'
);
SELECT is(
  public.is_species_row_sensitive(false, 'DD', 'Antilope mysterius', false),
  false,
  'DD status is non-sensitive when unknown-status sensitivity is disabled'
);

-- 6. Seeded flagship species are all sensitive
SELECT is(
  (SELECT COUNT(*)::int FROM public.species WHERE LOWER(common_name) IN (
    'tiger', 'snow leopard', 'black rhino', 'asian elephant', 'sunda pangolin',
    'leopard', 'lion', 'cheetah', 'eastern gorilla'
  ) AND is_sensitive = true),
  9,
  'All 9 flagship species are present and flagged is_sensitive = true'
);

SELECT * FROM finish();
ROLLBACK;
