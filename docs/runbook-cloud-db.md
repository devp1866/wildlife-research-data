# Cloud Database Runbook (Supabase + Post-Wipe Recovery)

> **Safety Warning:** Never run `supabase db reset --linked` or destructive SQL against a production Supabase project with live data. Always take a backup or confirm the database is intentionally empty first.

This runbook covers two paths to bring a cloud Supabase database in line with `supabase/migrations/` (`20260101000100` through `20260101002500`).

---

## Option A — Fresh Supabase Project (Recommended for an Empty/Wiped DB)

Because the database is already empty, provisioning a clean project guarantees zero leftover manual policies, publication entries, or drifted constraints.

1. Create a new Supabase project in the Supabase Dashboard (choose your region and Postgres 15+).
2. Link the CLI locally and push all migrations:
   ```bash
   supabase link --project-ref <new-project-ref>
   supabase db push
   ```
3. Seed the 9 flagship sensitive species (idempotent):
   - Paste [supabase/seed.sql](../supabase/seed.sql) into the Supabase SQL Editor and run it (or run `psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/seed.sql`).
4. Verify the schema by pasting [scripts/verify-schema.sql](../scripts/verify-schema.sql) into the SQL Editor. Every row must show `PASS`.
5. Update your deployment environment variables (`SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).

---

## Option B — Repair and Verify an Existing Supabase Project

1. Paste [scripts/verify-schema.sql](../scripts/verify-schema.sql) into the Supabase SQL Editor (read-only `SELECT` statements only).
2. Review any row reporting `FAIL`.
3. Apply any missing migrations in **strict timestamp order** via the SQL Editor (or `supabase db push` after verifying migration history with `supabase migration list`):
   - `20260101002300_drop_audit_user_fk.sql` — drops the leftover `sighting_audit_logs_user_id_fkey` referencing `auth.users` so GDPR erasure works with append-only audit triggers.
   - `20260101002400_camera_trigger_update_delete_perf.sql` — eliminates O(N²) full-camera scans on worker `UPDATE` and `DELETE` paths.
   - `20260101002500_sensitive_taxa_and_unknown_status.sql` — creates `public.sensitive_taxa` (14 genera), extends `enforce_species_sensitivity()`, enables fail-closed unknown-status handling, and preserves O(1) trigger fast paths.
4. Re-run [supabase/seed.sql](../supabase/seed.sql) (idempotent `WHERE NOT EXISTS` — safe on existing rows) to ensure all 9 flagship species exist.
5. Re-run [scripts/verify-schema.sql](../scripts/verify-schema.sql) and confirm **every** row returns `PASS`.

If `realtime:sightings_excluded` reports `FAIL`, remove `public.sightings` from `supabase_realtime` via migration `20260101001700_remove_realtime_sightings.sql`. If `rls:no_unexpected_policies` reports `FAIL`, inspect and remove any manually added policies in Supabase Dashboard → Authentication → Policies.

---

## Post-Wipe Operational Checklist

Complete these steps whenever data in a cloud environment has been wiped:

1. **Flush Redis** (prevents stale BullMQ jobs referencing deleted sighting IDs, stale rate-limit windows, and stale presigned URL cache entries):
   ```bash
   redis-cli -u "$REDIS_URL" FLUSHDB
   ```
   Or drain BullMQ queues specifically from `apps/api`:
   ```bash
   NODE_ENV=production npm run queue:drain --workspace=@wildlife/api -- --force
   ```
2. **Purge S3 objects — including ALL object versions and delete markers** (if bucket versioning is enabled, simple deletes leave historical versions behind and still bill storage / retain GPS-bearing legacy objects):
   - In AWS Console → S3 → your bucket → **Objects** → toggle **Show versions** → delete all versions and delete markers under `projects/`, OR use an S3 Lifecycle Expiration rule (`Expire current versions` + `Permanently delete noncurrent versions` + `Delete expired object delete markers`).
   - Confirm **Block all public access** is ON, CORS allows only your production web origin, and `projects/*/staging/` expires after 1 day.
3. **Re-seed species catalog** by running [supabase/seed.sql](../supabase/seed.sql) (confirm all 9 flagship species exist with `is_sensitive = true`).
4. **Re-create users and projects** through normal Auth signup/admin API flows, then assign project memberships and permissions (`view_precise_location` defaults to `researcher`, `project_lead`, `admin`).
5. **Rotate all production secrets and keys** (especially if any previous `.env` or credential was exposed):
   - Supabase `service_role` key & JWT secret (or migrate to the fresh project from Option A)
   - AWS IAM credentials / role trust policy (prefer IAM roles with zero static keys in production)
   - `OBFUSCATION_SECRET` (>= 32 bytes random hex)
   - `ML_SERVICE_API_KEY` (>= 32 bytes random hex)
   - `CERT_SIGNING_PRIVATE_KEY` (new Ed25519 PKCS#8 PEM; update `CERT_SIGNING_KEY_ID`)
   - `METRICS_TOKEN` (if `/metrics` is enabled)
6. **Verify live services**:
   - Confirm `SENSITIVE_WHEN_STATUS_UNKNOWN=true` in API and worker environments.
   - Check `GET /ready` returns HTTP `200` with `redis`, `supabase`, `s3`, and `ml_service` all `ok`.
