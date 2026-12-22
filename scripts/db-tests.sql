-- Standalone SQL test & benchmark for cameras.has_sensitive_species trigger.
-- Run against a local Supabase/Postgres DB with migrations applied:
--   psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f scripts/db-tests.sql
--
-- Everything runs inside a transaction and rolls back cleanly at the end.

BEGIN;

DO $$
DECLARE
  v_org_id uuid := gen_random_uuid();
  v_proj_id uuid := gen_random_uuid();
  v_cam_id uuid := gen_random_uuid();
  v_sp_lc uuid := gen_random_uuid();
  v_sp_en uuid := gen_random_uuid();
  v_sens_sighting uuid := gen_random_uuid();
  v_t0 timestamptz;
  v_t1 timestamptz;
  v_t2 timestamptz;
  v_first_half_ms double precision;
  v_second_half_ms double precision;
  v_flag boolean;
BEGIN
  INSERT INTO public.organizations (id, name) VALUES (v_org_id, 'Perf Test Org');
  INSERT INTO public.projects (id, org_id, name) VALUES (v_proj_id, v_org_id, 'Perf Test Project');
  INSERT INTO public.cameras (id, project_id, name) VALUES (v_cam_id, v_proj_id, 'CAM-PERF-01');

  INSERT INTO public.species (id, common_name, scientific_name, conservation_status)
  VALUES
    (v_sp_lc, 'perf deer ' || v_sp_lc, 'Cervus perf', 'LC'),
    (v_sp_en, 'perf tiger ' || v_sp_en, 'Panthera perf', 'EN');

  -- Verify species sensitivity trigger set EN = true, LC = false
  SELECT is_sensitive INTO v_flag FROM public.species WHERE id = v_sp_en;
  IF v_flag IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: EN species did not get is_sensitive = true';
  END IF;
  SELECT is_sensitive INTO v_flag FROM public.species WHERE id = v_sp_lc;
  IF v_flag IS TRUE THEN
    RAISE EXCEPTION 'FAIL: LC species unexpectedly marked sensitive';
  END IF;

  -- Insert 5,000 non-sensitive sightings in two halves to verify near-linear scaling
  v_t0 := clock_timestamp();
  INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
  SELECT
    gen_random_uuid(),
    v_proj_id,
    v_cam_id,
    v_sp_lc,
    'projects/' || v_proj_id || '/batch1_' || g || '.jpg',
    'verified'
  FROM generate_series(1, 2500) AS g;
  v_t1 := clock_timestamp();

  INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
  SELECT
    gen_random_uuid(),
    v_proj_id,
    v_cam_id,
    v_sp_lc,
    'projects/' || v_proj_id || '/batch2_' || g || '.jpg',
    'verified'
  FROM generate_series(1, 2500) AS g;
  v_t2 := clock_timestamp();

  v_first_half_ms := EXTRACT(EPOCH FROM (v_t1 - v_t0)) * 1000.0;
  v_second_half_ms := EXTRACT(EPOCH FROM (v_t2 - v_t1)) * 1000.0;
  RAISE NOTICE '5,000 non-sensitive inserts: first_2500=% ms, second_2500=% ms', ROUND(v_first_half_ms::numeric, 1), ROUND(v_second_half_ms::numeric, 1);

  -- Guard against quadratic blow-up (allow generous 3x jitter margin on CI runners)
  IF v_first_half_ms > 20 AND v_second_half_ms > (v_first_half_ms * 3.0) THEN
    RAISE EXCEPTION 'FAIL: insert loop appears super-linear (first=% ms, second=% ms)', v_first_half_ms, v_second_half_ms;
  END IF;

  SELECT has_sensitive_species INTO v_flag FROM public.cameras WHERE id = v_cam_id;
  IF v_flag IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: camera with only LC sightings should have has_sensitive_species = false';
  END IF;

  -- Inserting one EN sighting must flip flag to true
  INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
  VALUES (v_sens_sighting, v_proj_id, v_cam_id, v_sp_en, 'projects/' || v_proj_id || '/en.jpg', 'verified');
  SELECT has_sensitive_species INTO v_flag FROM public.cameras WHERE id = v_cam_id;
  IF v_flag IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: camera did not flip to has_sensitive_species = true after EN insert';
  END IF;

  -- Deleting that EN sighting must recompute flag back to false
  DELETE FROM public.sightings WHERE id = v_sens_sighting;
  SELECT has_sensitive_species INTO v_flag FROM public.cameras WHERE id = v_cam_id;
  IF v_flag IS NOT FALSE THEN
    RAISE EXCEPTION 'FAIL: camera did not flip back to false after EN sighting delete';
  END IF;

  -- Updating LC species conservation_status to CR must flip camera flag to true
  UPDATE public.species SET conservation_status = 'CR' WHERE id = v_sp_lc;
  SELECT has_sensitive_species INTO v_flag FROM public.cameras WHERE id = v_cam_id;
  IF v_flag IS NOT TRUE THEN
    RAISE EXCEPTION 'FAIL: camera did not flip to true after species status changed to CR';
  END IF;

  RAISE NOTICE 'PASS: All camera sensitivity trigger correctness and 5,000-insert scaling checks succeeded.';
END $$;

ROLLBACK;
