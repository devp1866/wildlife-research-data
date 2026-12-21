-- 018_audit_chain_and_certificates.sql
-- Additive, idempotent migration:
-- 1. Adds sightings.media_sha256 for verifiable media integrity.
-- 2. Makes public.sighting_audit_logs append-only with per-project SHA-256 hash
--    chaining serialized via pg_advisory_xact_lock, removes FK cascade from
--    public.sightings so audit records outlive deleted sightings, and enforces
--    DELETE prohibition unless transaction-local app.allow_audit_purge='on'.
-- 3. Adds public.verify_project_audit_chain(uuid) and public.delete_project_cascade_rpc(uuid).
-- 4. Adds public.provenance_certificates for persisted Ed25519-signed exports.

-- 1. Media hash on sightings
ALTER TABLE public.sightings
  ADD COLUMN IF NOT EXISTS media_sha256 TEXT;

CREATE INDEX IF NOT EXISTS idx_sightings_media_sha256
  ON public.sightings (project_id, media_sha256)
  WHERE media_sha256 IS NOT NULL;

-- 2. Drop FK cascades from sighting_audit_logs (sighting_id and user_id) so audit records
--    outlive deleted sightings AND GDPR auth.users deletions never trip the append-only UPDATE trigger.
DO $$
DECLARE
  v_constraint TEXT;
BEGIN
  FOR v_constraint IN
    SELECT tc.constraint_name
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema = kcu.table_schema
    JOIN information_schema.constraint_column_usage ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema = tc.table_schema
    WHERE tc.table_schema = 'public'
      AND tc.table_name = 'sighting_audit_logs'
      AND tc.constraint_type = 'FOREIGN KEY'
      AND (
        (kcu.column_name = 'sighting_id' AND ccu.table_name = 'sightings')
        OR (kcu.column_name = 'user_id' AND ccu.table_name = 'users')
      )
  LOOP
    EXECUTE format('ALTER TABLE public.sighting_audit_logs DROP CONSTRAINT %I', v_constraint);
  END LOOP;
END $$;

-- 3. Add hash-chain columns to sighting_audit_logs
ALTER TABLE public.sighting_audit_logs
  ADD COLUMN IF NOT EXISTS chain_seq BIGINT,
  ADD COLUMN IF NOT EXISTS prev_hash TEXT,
  ADD COLUMN IF NOT EXISTS row_hash TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_sighting_audit_project_chain_seq
  ON public.sighting_audit_logs (project_id, chain_seq)
  WHERE chain_seq IS NOT NULL;

-- Helper: deterministic SHA-256 hash of a single audit row using built-in sha256()
CREATE OR REPLACE FUNCTION public.compute_audit_row_hash(
  p_prev_hash TEXT,
  p_project_id UUID,
  p_sighting_id UUID,
  p_user_id UUID,
  p_action TEXT,
  p_previous_state JSONB,
  p_new_state JSONB,
  p_reason TEXT,
  p_timestamp TIMESTAMPTZ
)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT encode(
    sha256(
      convert_to(
        COALESCE(p_prev_hash, repeat('0', 64)) || '|' ||
        COALESCE(p_project_id::text, '') || '|' ||
        COALESCE(p_sighting_id::text, '') || '|' ||
        COALESCE(p_user_id::text, '') || '|' ||
        COALESCE(p_action, '') || '|' ||
        COALESCE(p_previous_state::text, '') || '|' ||
        COALESCE(p_new_state::text, '') || '|' ||
        COALESCE(p_reason, '') || '|' ||
        COALESCE(to_char(p_timestamp AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), ''),
        'UTF8'
      )
    ),
    'hex'
  );
$$;

-- Backfill existing unchained rows before enabling append-only UPDATE trigger
DO $$
DECLARE
  v_proj RECORD;
  v_row RECORD;
  v_prev_hash TEXT;
  v_seq BIGINT;
BEGIN
  FOR v_proj IN
    SELECT DISTINCT project_id FROM public.sighting_audit_logs WHERE row_hash IS NULL
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended(v_proj.project_id::text, 0));
    SELECT row_hash, chain_seq INTO v_prev_hash, v_seq
    FROM public.sighting_audit_logs
    WHERE project_id = v_proj.project_id AND row_hash IS NOT NULL
    ORDER BY chain_seq DESC
    LIMIT 1;

    v_prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
    v_seq := COALESCE(v_seq, 0);

    FOR v_row IN
      SELECT *
      FROM public.sighting_audit_logs
      WHERE project_id = v_proj.project_id AND row_hash IS NULL
      ORDER BY timestamp ASC, id ASC
    LOOP
      v_seq := v_seq + 1;
      UPDATE public.sighting_audit_logs
      SET chain_seq = v_seq,
          prev_hash = v_prev_hash,
          row_hash = public.compute_audit_row_hash(
            v_prev_hash,
            v_row.project_id,
            v_row.sighting_id,
            v_row.user_id,
            v_row.action,
            v_row.previous_state,
            v_row.new_state,
            v_row.reason,
            v_row.timestamp
          )
      WHERE id = v_row.id;

      SELECT row_hash INTO v_prev_hash FROM public.sighting_audit_logs WHERE id = v_row.id;
    END LOOP;
  END LOOP;
END $$;

-- 4. Triggers: hash-chaining on INSERT, reject UPDATE always, reject DELETE unless purge flag set
CREATE OR REPLACE FUNCTION public.trg_fn_sighting_audit_chain()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prev_hash TEXT;
  v_prev_seq BIGINT;
BEGIN
  IF NEW.timestamp IS NULL THEN
    NEW.timestamp := now();
  END IF;

  -- Serialize chain appends per project within the current transaction
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.project_id::text, 0));

  SELECT row_hash, chain_seq
    INTO v_prev_hash, v_prev_seq
  FROM public.sighting_audit_logs
  WHERE project_id = NEW.project_id
  ORDER BY chain_seq DESC NULLS LAST, timestamp DESC
  LIMIT 1;

  NEW.chain_seq := COALESCE(v_prev_seq, 0) + 1;
  NEW.prev_hash := COALESCE(v_prev_hash, repeat('0', 64));
  NEW.row_hash := public.compute_audit_row_hash(
    NEW.prev_hash,
    NEW.project_id,
    NEW.sighting_id,
    NEW.user_id,
    NEW.action,
    NEW.previous_state,
    NEW.new_state,
    NEW.reason,
    NEW.timestamp
  );

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_sighting_audit_no_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  RAISE EXCEPTION 'public.sighting_audit_logs is append-only; UPDATE is prohibited';
END;
$$;

CREATE OR REPLACE FUNCTION public.trg_fn_sighting_audit_no_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF current_setting('app.allow_audit_purge', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'public.sighting_audit_logs is append-only; DELETE requires project deletion RPC';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_sighting_audit_chain ON public.sighting_audit_logs;
CREATE TRIGGER trg_sighting_audit_chain
  BEFORE INSERT ON public.sighting_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_sighting_audit_chain();

DROP TRIGGER IF EXISTS trg_sighting_audit_no_update ON public.sighting_audit_logs;
CREATE TRIGGER trg_sighting_audit_no_update
  BEFORE UPDATE ON public.sighting_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_sighting_audit_no_update();

DROP TRIGGER IF EXISTS trg_sighting_audit_no_delete ON public.sighting_audit_logs;
CREATE TRIGGER trg_sighting_audit_no_delete
  BEFORE DELETE ON public.sighting_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_sighting_audit_no_delete();

-- 5. Audit Chain Verification RPC (service_role only)
CREATE OR REPLACE FUNCTION public.verify_project_audit_chain(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row RECORD;
  v_expected_prev TEXT := repeat('0', 64);
  v_expected_hash TEXT;
  v_count BIGINT := 0;
  v_head_hash TEXT := repeat('0', 64);
BEGIN
  FOR v_row IN
    SELECT *
    FROM public.sighting_audit_logs
    WHERE project_id = p_project_id
    ORDER BY chain_seq ASC NULLS FIRST, timestamp ASC, id ASC
  LOOP
    v_count := v_count + 1;
    IF v_row.prev_hash IS DISTINCT FROM v_expected_prev THEN
      RETURN jsonb_build_object(
        'valid', false,
        'row_count', v_count,
        'broken_row_id', v_row.id,
        'reason', 'prev_hash_mismatch',
        'head_hash', v_head_hash
      );
    END IF;

    v_expected_hash := public.compute_audit_row_hash(
      v_row.prev_hash,
      v_row.project_id,
      v_row.sighting_id,
      v_row.user_id,
      v_row.action,
      v_row.previous_state,
      v_row.new_state,
      v_row.reason,
      v_row.timestamp
    );

    IF v_row.row_hash IS DISTINCT FROM v_expected_hash THEN
      RETURN jsonb_build_object(
        'valid', false,
        'row_count', v_count,
        'broken_row_id', v_row.id,
        'reason', 'row_hash_mismatch',
        'head_hash', v_head_hash
      );
    END IF;

    v_expected_prev := v_row.row_hash;
    v_head_hash := v_row.row_hash;
  END LOOP;

  RETURN jsonb_build_object(
    'valid', true,
    'row_count', v_count,
    'head_hash', v_head_hash
  );
END;
$$;

REVOKE ALL ON FUNCTION public.verify_project_audit_chain(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_project_audit_chain(UUID) TO service_role;

-- 6. Project Delete RPC (the ONLY path allowed to purge audit rows for a deleted project)
CREATE OR REPLACE FUNCTION public.delete_project_cascade_rpc(p_project_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_deleted BOOLEAN := false;
BEGIN
  PERFORM set_config('app.allow_audit_purge', 'on', true);
  DELETE FROM public.projects WHERE id = p_project_id;
  v_deleted := FOUND;
  RETURN jsonb_build_object('success', v_deleted, 'project_id', p_project_id);
END;
$$;

REVOKE ALL ON FUNCTION public.delete_project_cascade_rpc(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_project_cascade_rpc(UUID) TO service_role;

-- 7. Provenance Certificates Table (persisted Ed25519-signed data exports)
CREATE TABLE IF NOT EXISTS public.provenance_certificates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  issued_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  payload JSONB NOT NULL,
  audit_head_hash TEXT NOT NULL,
  signature TEXT NOT NULL,
  key_id TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_provenance_certificates_project_issued
  ON public.provenance_certificates (project_id, issued_at DESC);

ALTER TABLE public.provenance_certificates ENABLE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
