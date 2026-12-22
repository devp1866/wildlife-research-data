-- scripts/verify-schema.sql
-- Read-only schema & security verification script for Supabase SQL Editor or psql.
-- Contains ONLY SELECT statements (zero DDL/DML writes).
-- Returns one row per check: (check_name, status, details) where status is PASS or FAIL.
--
-- Usage (local DB via psql):
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f scripts/verify-schema.sql
-- Usage (existing cloud Supabase):
--   Paste into the Supabase SQL Editor and click Run. Every row should read PASS.

WITH expected_tables(tbl) AS (
  VALUES
    ('organizations'),
    ('users'),
    ('projects'),
    ('project_members'),
    ('species'),
    ('cameras'),
    ('folders'),
    ('tags'),
    ('sightings'),
    ('sighting_tags'),
    ('documents'),
    ('document_tags'),
    ('permission_overrides'),
    ('invitations'),
    ('activity_log'),
    ('sighting_comments'),
    ('camera_maintenance_logs'),
    ('sighting_audit_logs'),
    ('provenance_certificates'),
    ('sensitive_taxa')
),
expected_columns(tbl, col) AS (
  VALUES
    ('projects', 'timezone'),
    ('projects', 'sensitive_species_overrides'),
    ('cameras', 'timezone'),
    ('cameras', 'has_sensitive_species'),
    ('species', 'is_sensitive'),
    ('sightings', 'media_sha256'),
    ('sighting_audit_logs', 'chain_seq'),
    ('sighting_audit_logs', 'prev_hash'),
    ('sighting_audit_logs', 'row_hash'),
    ('provenance_certificates', 'payload'),
    ('provenance_certificates', 'audit_head_hash'),
    ('provenance_certificates', 'signature'),
    ('provenance_certificates', 'key_id'),
    ('sensitive_taxa', 'genus'),
    ('sensitive_taxa', 'reason')
),
expected_triggers(tbl, trig) AS (
  VALUES
    ('sighting_audit_logs', 'trg_sighting_audit_chain'),
    ('sighting_audit_logs', 'trg_sighting_audit_no_update'),
    ('sighting_audit_logs', 'trg_sighting_audit_no_delete'),
    ('species', 'trg_enforce_species_sensitivity'),
    ('species', 'trg_species_sync_camera_sensitivity'),
    ('sightings', 'trg_sightings_sync_camera_sensitivity')
),
expected_indexes(idx) AS (
  VALUES
    ('idx_sightings_camera_species'),
    ('idx_cameras_project_sensitive'),
    ('idx_sensitive_taxa_lower_genus'),
    ('idx_sighting_audit_project_chain_seq'),
    ('idx_provenance_certificates_project_issued')
),
expected_functions(fn) AS (
  VALUES
    ('verify_project_audit_chain'),
    ('delete_project_cascade_rpc'),
    ('is_species_row_sensitive'),
    ('enforce_species_sensitivity'),
    ('recompute_camera_has_sensitive_species'),
    ('sensitive_when_status_unknown_enabled')
)
SELECT check_name, status, details
FROM (
  -- 1. Expected tables exist
  SELECT
    1 AS ord,
    'table:' || et.tbl AS check_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.tables t
      WHERE t.table_schema = 'public' AND t.table_name = et.tbl AND t.table_type = 'BASE TABLE'
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'public.' || et.tbl || ' base table' AS details
  FROM expected_tables et

  UNION ALL

  -- 2. Expected columns exist
  SELECT
    2 AS ord,
    'column:' || ec.tbl || '.' || ec.col AS check_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM information_schema.columns c
      WHERE c.table_schema = 'public' AND c.table_name = ec.tbl AND c.column_name = ec.col
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'public.' || ec.tbl || '.' || ec.col AS details
  FROM expected_columns ec

  UNION ALL

  -- 3. Expected triggers exist and are enabled
  SELECT
    3 AS ord,
    'trigger:' || tr.tbl || '.' || tr.trig AS check_name,
    CASE WHEN EXISTS (
      SELECT 1
      FROM pg_trigger tg
      JOIN pg_class rel ON rel.oid = tg.tgrelid
      JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
      WHERE nsp.nspname = 'public'
        AND rel.relname = tr.tbl
        AND tg.tgname = tr.trig
        AND NOT tg.tgisinternal
        AND tg.tgenabled IN ('O', 'A')
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'enabled trigger on public.' || tr.tbl AS details
  FROM expected_triggers tr

  UNION ALL

  -- 4. Expected indexes exist
  SELECT
    4 AS ord,
    'index:' || ei.idx AS check_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM pg_indexes i
      WHERE i.schemaname = 'public' AND i.indexname = ei.idx
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'index public.' || ei.idx AS details
  FROM expected_indexes ei

  UNION ALL

  -- 5. Expected helper / RPC functions exist
  SELECT
    5 AS ord,
    'function:' || ef.fn AS check_name,
    CASE WHEN EXISTS (
      SELECT 1
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public' AND p.proname = ef.fn
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'function public.' || ef.fn AS details
  FROM expected_functions ef

  UNION ALL

  -- 6. Zero foreign keys remaining on sighting_audit_logs.{sighting_id, user_id}
  SELECT
    6 AS ord,
    'audit:no_blocking_fks' AS check_name,
    CASE WHEN COUNT(*) = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    CASE WHEN COUNT(*) = 0
      THEN 'No FK constraints on sighting_audit_logs.{sighting_id,user_id}'
      ELSE 'Unexpected FK(s): ' || STRING_AGG(con.conname, ', ')
    END AS details
  FROM pg_constraint con
  JOIN pg_class rel ON rel.oid = con.conrelid
  JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
  JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
  WHERE con.contype = 'f'
    AND nsp.nspname = 'public'
    AND rel.relname = 'sighting_audit_logs'
    AND att.attname IN ('sighting_id', 'user_id')

  UNION ALL

  -- 7. sensitive_taxa populated with at least the 14 required genera
  SELECT
    7 AS ord,
    'data:sensitive_taxa_seeded' AS check_name,
    CASE WHEN (
      SELECT COUNT(*) FROM public.sensitive_taxa
      WHERE genus IN (
        'Panthera', 'Acinonyx', 'Diceros', 'Ceratotherium', 'Rhinoceros',
        'Dicerorhinus', 'Elephas', 'Loxodonta', 'Manis', 'Phataginus',
        'Smutsia', 'Gorilla', 'Pan', 'Pongo'
      )
    ) = 14 THEN 'PASS' ELSE 'FAIL' END AS status,
    'Expected 14 required genera in public.sensitive_taxa' AS details

  UNION ALL

  -- 8. RLS enabled on EVERY non-extension base table in public schema
  SELECT
    8 AS ord,
    'rls:' || c.relname AS check_name,
    CASE WHEN c.relrowsecurity THEN 'PASS' ELSE 'FAIL' END AS status,
    CASE WHEN c.relrowsecurity THEN 'RLS enabled' ELSE 'RLS DISABLED on public.' || c.relname END AS details
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND NOT EXISTS (
      SELECT 1 FROM pg_depend d
      WHERE d.classid = 'pg_class'::regclass
        AND d.objid = c.oid
        AND d.deptype = 'e'
    )

  UNION ALL

  -- 9. public.sightings NOT in supabase_realtime publication
  SELECT
    9 AS ord,
    'realtime:sightings_excluded' AS check_name,
    CASE WHEN NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'sightings'
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'public.sightings must not be published via supabase_realtime' AS details

  UNION ALL

  -- 10. public.sightings REPLICA IDENTITY is DEFAULT ('d')
  SELECT
    10 AS ord,
    'realtime:sightings_replica_identity_default' AS check_name,
    CASE WHEN COALESCE((
      SELECT c.relreplident::text
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relname = 'sightings'
    ), '') = 'd' THEN 'PASS' ELSE 'FAIL' END AS status,
    'public.sightings relreplident should be d (DEFAULT)' AS details

  UNION ALL

  -- 11. Zero unexpected RLS policies on public schema tables
  SELECT
    11 AS ord,
    'rls:no_unexpected_policies' AS check_name,
    CASE WHEN COUNT(*) = 0 THEN 'PASS' ELSE 'FAIL' END AS status,
    CASE WHEN COUNT(*) = 0
      THEN 'Zero manual policies on public.*'
      ELSE 'Unexpected policy(ies): ' || STRING_AGG(tablename || '.' || policyname, ', ')
    END AS details
  FROM pg_policies
  WHERE schemaname = 'public'

  UNION ALL

  -- 12. PostGIS extension installed
  SELECT
    12 AS ord,
    'extension:postgis' AS check_name,
    CASE WHEN EXISTS (
      SELECT 1 FROM pg_extension WHERE extname = 'postgis'
    ) THEN 'PASS' ELSE 'FAIL' END AS status,
    'PostGIS extension required for geography(Point, 4326) columns' AS details
) checks
ORDER BY ord, check_name;
