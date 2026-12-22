-- pgTAP scaling & correctness test mirroring the real ML worker path
-- (detect-species.worker.ts updates each sighting row individually with species_id).
--
-- Inserts 5,000 sightings with species_id = NULL on one camera, then updates each
-- sighting individually to a non-sensitive (LC) species in two halves of 2,500.
-- Fails if:
--   - second_half > 2.0 * first_half (when first_half > 50 ms)
--   - total update duration exceeds the absolute cap (15,000 ms)
-- Also verifies sensitive flip:
--   - assigning one sighting to EN flips has_sensitive_species = true
--   - reassigning that sighting to LC flips has_sensitive_species = false
--   - reassigning it to EN flips true again, and deleting it flips false again
BEGIN;

SELECT plan(5);

INSERT INTO public.organizations (id, name)
VALUES ('10000000-0000-4000-8000-0000000000b1', 'Perf Org');

INSERT INTO public.projects (id, org_id, name)
VALUES ('20000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-0000000000b1', 'Perf Project');

INSERT INTO public.cameras (id, project_id, name)
VALUES ('30000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000b1', 'CAM-PERF');

INSERT INTO public.species (id, common_name, scientific_name, conservation_status)
VALUES
  ('40000000-0000-4000-8000-0000000000b1', 'perf chital', 'Axis axis', 'LC'),
  ('40000000-0000-4000-8000-0000000000b2', 'perf tiger', 'Panthera tigris', 'EN');

-- Pre-insert 5,000 sightings with species_id NULL (matches ingest-media.worker.ts output)
INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
SELECT
  ('50000000-0000-4000-8000-' || LPAD(g::text, 12, '0'))::uuid,
  '20000000-0000-4000-8000-0000000000b1',
  '30000000-0000-4000-8000-0000000000b1',
  NULL,
  'p/worker_' || g || '.jpg',
  'unprocessed'
FROM generate_series(1, 5000) g;

SELECT lives_ok(
  $$
  DO $body$
  DECLARE
    g integer;
    t0 timestamptz;
    t1 timestamptz;
    t2 timestamptz;
    ms1 double precision;
    ms2 double precision;
    total_ms double precision;
    abs_limit_ms constant double precision := 15000.0;
  BEGIN
    t0 := clock_timestamp();
    FOR g IN 1..2500 LOOP
      UPDATE public.sightings
      SET status = 'auto_tagged',
          species_id = '40000000-0000-4000-8000-0000000000b1'
      WHERE id = ('50000000-0000-4000-8000-' || LPAD(g::text, 12, '0'))::uuid;
    END LOOP;
    t1 := clock_timestamp();

    FOR g IN 2501..5000 LOOP
      UPDATE public.sightings
      SET status = 'auto_tagged',
          species_id = '40000000-0000-4000-8000-0000000000b1'
      WHERE id = ('50000000-0000-4000-8000-' || LPAD(g::text, 12, '0'))::uuid;
    END LOOP;
    t2 := clock_timestamp();

    ms1 := EXTRACT(EPOCH FROM (t1 - t0)) * 1000.0;
    ms2 := EXTRACT(EPOCH FROM (t2 - t1)) * 1000.0;
    total_ms := ms1 + ms2;

    RAISE NOTICE 'worker UPDATE perf: first_2500=% ms, second_2500=% ms, total=% ms',
      ROUND(ms1::numeric, 1), ROUND(ms2::numeric, 1), ROUND(total_ms::numeric, 1);

    IF ms1 > 50.0 AND ms2 > (ms1 * 2.0) THEN
      RAISE EXCEPTION 'Worker UPDATE loop super-linear: first_2500=% ms, second_2500=% ms (limit 2.0x)', ms1, ms2;
    END IF;

    IF total_ms > abs_limit_ms THEN
      RAISE EXCEPTION 'Worker UPDATE loop exceeded absolute time limit: total=% ms (limit=% ms)', total_ms, abs_limit_ms;
    END IF;
  END $body$;
  $$,
  '5,000 per-row NULL->LC worker UPDATEs scale linearly within 15s'
);

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000b1'),
  false,
  'Camera flag remains false after 5,000 NULL->LC worker UPDATEs'
);

-- Assign one row to EN -> flag flips true
UPDATE public.sightings
SET species_id = '40000000-0000-4000-8000-0000000000b2'
WHERE id = '50000000-0000-4000-8000-000000000001'::uuid;

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000b1'),
  true,
  'Reassigning one sighting to EN flips cameras.has_sensitive_species = true'
);

-- Reassign that row back to LC -> flag flips false
UPDATE public.sightings
SET species_id = '40000000-0000-4000-8000-0000000000b1'
WHERE id = '50000000-0000-4000-8000-000000000001'::uuid;

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000b1'),
  false,
  'Reassigning the sole EN sighting back to LC flips cameras.has_sensitive_species = false'
);

-- Assign to EN again, then delete it -> flag flips false
UPDATE public.sightings
SET species_id = '40000000-0000-4000-8000-0000000000b2'
WHERE id = '50000000-0000-4000-8000-000000000002'::uuid;
DELETE FROM public.sightings
WHERE id = '50000000-0000-4000-8000-000000000002'::uuid;

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000b1'),
  false,
  'Deleting the sole EN sighting flips cameras.has_sensitive_species = false'
);

SELECT * FROM finish();
ROLLBACK;
