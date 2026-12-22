-- Migration: 20260101002300_drop_audit_user_fk.sql
-- Purpose: Drop the remaining FK constraint from public.sighting_audit_logs.user_id
-- to auth.users(id). Migration 20260101001800 missed it because it filtered
-- ccu.table_schema = tc.table_schema ('public'), whereas the FK references 'auth'.
-- Required so GDPR auth.users deletion never triggers ON DELETE SET NULL against
-- the append-only BEFORE UPDATE trigger, and audit rows survive user erasure.

ALTER TABLE public.sighting_audit_logs
  DROP CONSTRAINT IF EXISTS sighting_audit_logs_user_id_fkey;

DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  FOR v_constraint IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
    WHERE con.contype = 'f'
      AND nsp.nspname = 'public'
      AND rel.relname = 'sighting_audit_logs'
      AND att.attname IN ('sighting_id', 'user_id')
  LOOP
    EXECUTE format('ALTER TABLE public.sighting_audit_logs DROP CONSTRAINT IF EXISTS %I', v_constraint);
  END LOOP;
END $$;
