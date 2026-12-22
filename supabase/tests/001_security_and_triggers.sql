-- pgTAP test suite covering:
--   - Append-only sighting_audit_logs (UPDATE blocked, DELETE blocked without purge flag)
--   - Deleting a sighting preserves its audit rows
--   - verify_project_audit_chain validates the SHA-256 hash chain
--   - species sensitivity trigger (CR/EN/VU -> true; never auto-clears true)
--   - cameras.has_sensitive_species trigger (insert, delete, species status change)
--   - delete_project_cascade_rpc purges project + audit rows cleanly
--
-- Run via: supabase test db

BEGIN;

SELECT plan(14);

-- Fixtures
INSERT INTO public.organizations (id, name)
VALUES ('10000000-0000-4000-8000-0000000000a1', 'pgTAP Org');

INSERT INTO public.projects (id, org_id, name)
VALUES ('20000000-0000-4000-8000-0000000000a1', '10000000-0000-4000-8000-0000000000a1', 'pgTAP Project');

INSERT INTO public.cameras (id, project_id, name)
VALUES ('30000000-0000-4000-8000-0000000000a1', '20000000-0000-4000-8000-0000000000a1', 'CAM-TAP-01');

-- Species sensitivity trigger
INSERT INTO public.species (id, common_name, scientific_name, conservation_status)
VALUES
  ('40000000-0000-4000-8000-0000000000e1', 'pgtap tiger', 'Panthera tigris', 'EN'),
  ('40000000-0000-4000-8000-0000000000e2', 'pgtap pangolin', 'Manis javanica', NULL),
  ('40000000-0000-4000-8000-0000000000e3', 'pgtap deer', 'Axis axis', 'LC');

SELECT is(
  (SELECT is_sensitive FROM public.species WHERE id = '40000000-0000-4000-8000-0000000000e1'),
  true,
  'INSERT EN species auto-sets is_sensitive = true'
);

UPDATE public.species SET conservation_status = 'CR' WHERE id = '40000000-0000-4000-8000-0000000000e2';
SELECT is(
  (SELECT is_sensitive FROM public.species WHERE id = '40000000-0000-4000-8000-0000000000e2'),
  true,
  'UPDATE NULL -> CR species auto-sets is_sensitive = true'
);

UPDATE public.species SET conservation_status = 'LC' WHERE id = '40000000-0000-4000-8000-0000000000e2';
SELECT is(
  (SELECT is_sensitive FROM public.species WHERE id = '40000000-0000-4000-8000-0000000000e2'),
  true,
  'UPDATE CR -> LC never auto-clears is_sensitive back to false'
);

-- Sightings + camera sensitivity flag trigger
INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
VALUES ('50000000-0000-4000-8000-0000000000c1', '20000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-0000000000a1', '40000000-0000-4000-8000-0000000000e3', 'projects/p/lc.jpg', 'verified');

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000a1'),
  false,
  'Non-sensitive sighting leaves cameras.has_sensitive_species = false'
);

INSERT INTO public.sightings (id, project_id, camera_id, species_id, s3_object_key, status)
VALUES ('50000000-0000-4000-8000-0000000000c2', '20000000-0000-4000-8000-0000000000a1', '30000000-0000-4000-8000-0000000000a1', '40000000-0000-4000-8000-0000000000e1', 'projects/p/en.jpg', 'verified');

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000a1'),
  true,
  'Sensitive sighting sets cameras.has_sensitive_species = true'
);

-- Audit log append-only tests
INSERT INTO public.sighting_audit_logs (sighting_id, project_id, user_id, action, previous_state, new_state, reason)
VALUES
  ('50000000-0000-4000-8000-0000000000c2', '20000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'verify_species', '{"status":"needs_review"}'::jsonb, '{"status":"verified"}'::jsonb, 'Initial verify'),
  ('50000000-0000-4000-8000-0000000000c2', '20000000-0000-4000-8000-0000000000a1', gen_random_uuid(), 'delete_sighting', '{"status":"verified"}'::jsonb, '{"deleted":true}'::jsonb, 'Delete snapshot');

SELECT throws_ok(
  $$UPDATE public.sighting_audit_logs SET reason = 'tampered' WHERE project_id = '20000000-0000-4000-8000-0000000000a1'$$,
  NULL,
  'public.sighting_audit_logs is append-only; UPDATE is prohibited',
  'UPDATE on sighting_audit_logs is blocked'
);

SELECT throws_ok(
  $$DELETE FROM public.sighting_audit_logs WHERE project_id = '20000000-0000-4000-8000-0000000000a1'$$,
  NULL,
  'public.sighting_audit_logs is append-only; DELETE requires project deletion RPC',
  'DELETE on sighting_audit_logs outside purge flag is blocked'
);

-- Deleting the sensitive sighting must succeed, preserve audit rows, and recompute camera flag back to false
SELECT lives_ok(
  $$DELETE FROM public.sightings WHERE id = '50000000-0000-4000-8000-0000000000c2'$$,
  'Deleting a sighting succeeds despite append-only audit logs'
);

SELECT is(
  (SELECT COUNT(*)::int FROM public.sighting_audit_logs WHERE sighting_id = '50000000-0000-4000-8000-0000000000c2'),
  2,
  'Audit log rows survive sighting deletion'
);

SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000a1'),
  false,
  'Deleting the only sensitive sighting recomputes cameras.has_sensitive_species = false'
);

-- Promoting LC species to CR must recompute camera flag to true
UPDATE public.species SET conservation_status = 'CR' WHERE id = '40000000-0000-4000-8000-0000000000e3';
SELECT is(
  (SELECT has_sensitive_species FROM public.cameras WHERE id = '30000000-0000-4000-8000-0000000000a1'),
  true,
  'Changing linked species status to CR flips cameras.has_sensitive_species = true'
);

-- Chain verification RPC must report valid with 2 rows
SELECT is(
  (SELECT public.verify_project_audit_chain('20000000-0000-4000-8000-0000000000a1')->>'valid'),
  'true',
  'verify_project_audit_chain reports valid = true'
);

SELECT is(
  (SELECT (public.verify_project_audit_chain('20000000-0000-4000-8000-0000000000a1')->>'row_count')::int),
  2,
  'verify_project_audit_chain reports row_count = 2'
);

-- delete_project_cascade_rpc purges project and audit logs cleanly
SELECT is(
  (SELECT (public.delete_project_cascade_rpc('20000000-0000-4000-8000-0000000000a1')->>'success')::boolean),
  true,
  'delete_project_cascade_rpc deletes project and purges audit rows'
);

SELECT * FROM finish();
ROLLBACK;
