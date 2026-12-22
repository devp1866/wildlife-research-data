-- pgTAP scaling test: 5,000 non-sensitive inserts on one camera must stay
-- roughly linear (no per-INSERT full-camera EXISTS scan) and leave flag false.
BEGIN;

SELECT plan(2);

INSERT INTO public.organizations (id, name) VALUES ('10000000-0000-4000-8000-0000000000b1', 'Perf Org');
INSERT INTO public.projects (id, org_id, name) VALUES ('20000000-0000-4000-8000-0000000000b1', '10000000-0000-4000-8000-0000000000b1', 'Perf Project');
INSERT INTO public.cameras (id, project_id, name) VALUES ('30000000-0000-4000-8000-0000000000b1', '20000000-0000-4000-8000-0000000000b1', 'CAM-PERF');
INSERT INTO public.species (id, common_name, scientific_name, conservation_status) VALUES ('40000000-0000-4000-8000-0000000000b1', 'perf chital', 'Axis axis', 'LC');

SELECT lives_ok(
  $$
  DO $body$
  DECLARE
    t0 timestamptz;
    t1 timestamptz;
    t2 timestamptz;
    ms1 double precision;
    ms2 double precision;
  BEGIN
    t0 := clock_timestamp();
    INSERT INTO public.sightings (project_id, camera_id, species_id, s3_object_key, status)
    SELECT '20000000-0000-4000-8000-0000000000b1', '30000000-0000-4000-8000-0000000000b1', '40000000-0000-4000-8000-0000000000b1', 'p/b1_' || g || '.jpg', 'verified'
    FROM generate_series(1, 2500) g;
    t1 := clock_timestamp();

    INSERT INTO public.sightings (project_id, camera_id, species_id, s3_object_key, status)
    SELECT '20000000-0000-4000-8000-0000000000b1', '30000000-0000-4000-8000-0000000000b1', '40000000-0000-4000-8000-0000000000b1', 'p/b2_' || g || '.jpg', 'verified'
    FROM generate_series(1, 2500) g;
    t2 := clock_timestamp();

    ms1 := EXTRACT(EPOCH FROM (t1 - t0)) * 1000.0;
    ms2 := EXTRACT(EPOCH FROM (t2 - t1)) * 1000.0;
    IF ms1 > 20 AND ms2 > (ms1 * 3.0) THEN
      RAISE EXCEPTION 'Insert loop super-linear: first_2500=% ms, second_2500=% ms', ms1, ms2;
    END IF;
  END $body$;
  $$,
  '5,000 non-sensitive inserts scale roughly linearly'
);

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000b1'),
  false,
  'Camera flag remains false after 5,000 non-sensitive inserts'
);

SELECT * FROM finish();
ROLLBACK;
