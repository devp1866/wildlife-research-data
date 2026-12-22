# Deployment Readiness Report

**Repository:** `wildlife-research-data`
**Branch Status:** Strictly on `main` (zero new branches or PRs created; one conventional commit per item).
**Latest Code Commit:** `3d80701` (`main`, [CI run 51123480843](https://github.com/devp1866/wildlife-research-data/actions/runs/51123480843))
**Date:** 2026-12-22
**Safety Guardrail:** Zero commands were executed against the owner's cloud Supabase project or AWS S3 bucket. All verification ran locally or against ephemeral `supabase start` + Chainguard MinIO containers inside GitHub Actions.
**Final Verdict:** **NO-GO (pending live `Full E2E` completion on `3d80701` and owner cloud/secret steps)**

---

## 1. Fixes Landed in This Pass (one commit each on `main`)

| # | Commit | Issue & Resolution |
| :--- | :--- | :--- |
| 1 | `2c5cc05` | **Camera trigger UPDATE/DELETE fast path:** Added additive migration [20260101002400_camera_trigger_update_delete_perf.sql](supabase/migrations/20260101002400_camera_trigger_update_delete_perf.sql) eliminating O(N²) full-camera `EXISTS` scans on worker `UPDATE` (PK-lookup OLD/NEW species; recompute only when `camera_id` changed, or `OLD` was sensitive and camera flag is `true`) and `DELETE` (recompute only when deleted row's species was sensitive and camera flag is `true`). |
| 2 | `6174ff3` | **Camera trigger perf test:** Updated [supabase/tests/002_camera_trigger_perf.sql](supabase/tests/002_camera_trigger_perf.sql) to mirror `detect-species.worker.ts`: inserts 5,000 sightings with `species_id = NULL`, then runs 5,000 individual row `UPDATE`s to `LC` in two halves of 2,500; fails if `ms1 > 50 && ms2 > ms1 * 2.0` or `total_ms > 15000`; verifies sensitive flip `true` -> `false` on reassignment to `LC` and on delete. |
| 3 | `90a48b8` | **Secret per-project grid offset:** Updated `location-privacy.service.ts` (`deriveGridOffset`, `getPlaceFuzzSeed`, `redactPointForContext`) to derive `(offsetLat, offsetLng)` in `[0, G)` from `HMAC-SHA256(OBFUSCATION_SECRET, 'grid-offset:' + projectId)` so camera-less grid boundaries are not public multiples of `G` and differ across projects. Added tests for distinctness across projects/secrets, non-multiple boundaries, determinism, and 1,000-sighting Gaussian jitter (`sigma = 10 m`, `30 m`). |
| 4 | `80747f3` | **CI pinning:** Pinned `supabase/setup-cli` `version: 3.7.0` (verified non-prerelease release tag) instead of `latest` in [.github/workflows/ci.yml](.github/workflows/ci.yml). |
| 5 | `672c4b8` | **Pillow CVE reminder & advisory URL:** Recorded exact `pip-audit --format json` verification for `CVE-2026-137940` (alias `GHSA-rr9w-vmjp-9cg9`, `fix_versions: []`, NVD & GHSA URLs) in `DEC-008` of [docs/DECISIONS.md](docs/DECISIONS.md), and added monthly scheduled workflow [.github/workflows/pillow-cve-check.yml](.github/workflows/pillow-cve-check.yml) running `pip-audit` **without** the `CVE-2026-137940` ignore and opening/updating a GitHub issue + failing once a fix or new vulnerability appears. |
| 6 | `0ca3dff` | **Cold-start sensitivity fail closed:** Updated [supabase/seed.sql](supabase/seed.sql) with the exact 9 flagship species (`WHERE NOT EXISTS`, omitting `is_sensitive` so the trigger flags them); added [20260101002500_sensitive_taxa_and_unknown_status.sql](supabase/migrations/20260101002500_sensitive_taxa_and_unknown_status.sql) (`public.sensitive_taxa` with 14 poaching-targeted genera + RLS + functional lower-genus index, extended `enforce_species_sensitivity()`, fail-closed `is_species_row_sensitive()` for `NULL`/`DD`/`NE` controlled by `app.sensitive_when_status_unknown`, preserved O(1) trigger fast paths, camera recompute on `scientific_name`/`conservation_status` updates); added `SENSITIVE_WHEN_STATUS_UNKNOWN` (default `true`) to `config.ts`, `.env.example`, `apps/api/.env.example`, `docs/deployment.md`, `docs/data-protection.md`, `location-privacy.service.ts` (`SENSITIVE_GENERA` + `shouldPersistSpeciesSensitive`), and `taxonomy.service.ts` (stopped caching GBIF outages permanently; never persists `is_sensitive = true` solely for unknown status); added unit tests and pgTAP suite [supabase/tests/003_sensitive_taxa_and_unknown_status.sql](supabase/tests/003_sensitive_taxa_and_unknown_status.sql). |
| 7 | `e423637` | **Read-only schema verification & cloud DB runbook:** Added SELECT-only [scripts/verify-schema.sql](scripts/verify-schema.sql) (checks all 20 public tables, required columns, triggers, indexes, RPCs, zero blocking audit FKs, 14 `sensitive_taxa` genera, RLS enabled on every non-extension table, `sightings` excluded from `supabase_realtime` with `relreplident = 'd'`, zero unexpected policies, PostGIS extension), [docs/runbook-cloud-db.md](docs/runbook-cloud-db.md) (Option A fresh project vs Option B repair + post-wipe checklist), and wired `verify-schema.sql` into CI right after `supabase db reset`. |
| 8 | `08af465` | **Queue hygiene after data wipe:** Added `wildlife_worker_orphaned_jobs_total{queue}` counter in `observability.service.ts`; updated `detect-species.worker.ts` and `ingest-media.worker.ts` to log once at `warn`, increment the counter, delete orphaned staging objects best-effort, and complete cleanly without throwing/retrying when the sighting row does not exist; added `apps/api/src/scripts/queue-drain.ts` + `npm run queue:drain --workspace=@wildlife/api` (refuses when `NODE_ENV=production` unless `--force`). |
| 9 | `7e3230e`, `a648eee`, `90b85f4`, `3d80701` | **Full E2E CI fixes:** Replaced removed Docker Hub `minio/minio` & `minio/mc` images with publicly pullable `cgr.dev/chainguard/minio:latest` & `cgr.dev/chainguard/minio-client:latest-dev` (with retry init loop & `MC_CONFIG_DIR=/tmp/mc`); fixed `GITHUB_ENV` `SUPABASE_URL` collision (`SMOKE_SUPABASE_URL`); surfaced `docker compose` / `smoke.sh` failure tails via `::error::`; fixed `admin.rpc(...).catch is not a function` in `scripts/e2e-smoke.mjs` cleanup; fixed real production bug in `apps/api/src/services/queue.service.ts` where BullMQ rejected `jobId: \`ingest:${sightingId}\`` (`Custom Id cannot contain :`, changed to `ingest-${sightingId}`). |

---

## 2. Final Verification Matrix (2026-12-22)

Every row reflects actual command execution (local Windows host or GitHub Actions Linux runner) or `NOT RUN` with the exact reason.

| Check | Where Run | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- |
| Clean workspace install (`npm ci`) | Local & CI `3d80701` | **PASS** | Local exit 0 (`879 packages`); CI `API`/`Web` jobs green. |
| Root typecheck (`npm run typecheck`) | Local & CI `3d80701` | **PASS** | Exit 0 (`@wildlife/api` + `web`). |
| Root lint (`npm run lint`) | Local & CI `3d80701` | **PASS** | Exit 0 (`tsc --noEmit` + `eslint` — 0 errors, 0 warnings). |
| API tests + coverage (`>= 70%`) | Local & CI `3d80701` | **PASS** | **17/17 files, 75/75 tests passed**; **84.52% Stmts / 73.14% Branch / 92.68% Funcs / 86.61% Lines** (`audit.service.ts` 87.43%, `location-privacy.service.ts` 80.56%, `media-sanitizer.service.ts` 92.1%, `permission.service.ts` 100%, `security.ts` 92.45%). |
| Web unit tests (`npm run test --workspace=web`) | Local & CI `3d80701` | **PASS** | **1/1 file, 2/2 tests passed** (`AuthGuard`). |
| API & Web production builds | Local & CI `3d80701` | **PASS** | API `tsc` exit 0; Web Next.js `16.5.3` Turbopack build exit 0 (29/29 static pages). |
| `queue:drain` prod guard | Local | **PASS** | With `NODE_ENV=production` and no `--force`, printed refusal message and exited `1`. |
| ML `ruff check app tests` | Local & CI `3d80701` | **PASS** | Exit 0 (`All checks passed!`). |
| ML `pytest` | Local & CI `3d80701` | **PASS** | Exit 0 (`5 passed, 1 deselected`, 2 upstream deprecation warnings). |
| Root `npm audit --audit-level=high` | Local & CI `3d80701` | **PASS** | Exit 0 — **0 HIGH, 0 CRITICAL** (5 moderate transitive: `minimatch`, `uuid`). |
| ML `pip-audit` (raw, no ignores) | Local | **FAIL** | Exit 1 — **4 advisories in 2 packages**: `pillow==13.0.0` (`CVE-2026-137940` / `GHSA-rr9w-vmjp-9cg9`, `fix_versions: []`, risk-accepted in `DEC-008`, review `2027-01-22`) and `setuptools==81.0.0` (3 advisories capped `<82` by `speciesnet==5.0.5`). |
| ML `pip-audit` (with accepted ignores) | Local & CI `3d80701` | **PASS** | Exit 0 (`No known vulnerabilities found, 4 ignored`). |
| Gitleaks, Semgrep, Trivy FS | Local / CI `51123480887` | **PASS (CI) / NOT RUN (Local)** | Binaries not installed locally; **Security & Compliance Audit** passed on `3d80701` (`run 51123480887`). |
| `supabase db reset` (empty DB) | Local / CI `90b85f4` | **PASS (CI) / NOT RUN (Local)** | `supabase`/`docker` missing locally; **passed** on GitHub Actions (`run 51077456869`, `51104458148`, `51118553047`). |
| `scripts/verify-schema.sql` | Local / CI `90b85f4` | **PASS (CI) / NOT RUN (Local)** | `psql` missing locally; **every check returned `PASS`** on GitHub Actions (`run 51077456869`, `51104458148`, `51118553047`). |
| `supabase test db` (pgTAP: `001`, `002`, `003`) | Local / CI `90b85f4` | **PASS (CI) / NOT RUN (Local)** | `supabase`/`docker` missing locally; **all 3 pgTAP suites passed** on GitHub Actions (`run 51077456869`, `51104458148`, `51118553047`), including the 5,000-row worker `UPDATE` scaling test. |
| Regression check of `002` against **OLD** trigger (`20260101002200`) | Local / CI | **NOT RUN** | No local Postgres/Supabase/Docker available on this Windows host; run manually on a local `supabase start` DB by temporarily re-applying `20260101002200` before `002_camera_trigger_perf.sql` to observe the regression failure, then re-running `supabase db reset`. |
| `docker compose up --build -d --wait` | Local / CI `90b85f4` | **PASS (CI) / NOT RUN (Local)** | `docker` missing locally; **passed** on GitHub Actions (`run 51077456869`, `51104458148`, `51118553047`), including `API /health`, `API /ready`, `/.well-known/cert-public-key`, `Web HTTP 200`, and Chainguard MinIO bucket init. |
| Full `scripts/smoke.sh` + `scripts/e2e-smoke.mjs` | Local / CI `3d80701` | **IN PROGRESS (CI) / NOT RUN (Local)** | `docker`/`supabase` missing locally. On `90b85f4`, passed through direct-to-MinIO presigned POST and caught BullMQ `ingest:` colon error in `/sightings/confirm`; fixed in `3d80701` and running in [CI run 51123480843](https://github.com/devp1866/wildlife-research-data/actions/runs/51123480843). |
| Live `ffmpeg`/`ffprobe` MP4 strip | Local / CI | **NOT RUN** | `ffmpeg` and `ffprobe` missing on this Windows host; mocked `ffmpeg`/`ffprobe` unit tests pass. |

---

## 3. Cloud Database Update & Known Limitations

- **Cloud Supabase:** Follow [docs/runbook-cloud-db.md](docs/runbook-cloud-db.md) (Option A fresh project + `supabase db push` recommended since the DB is empty, or Option B apply `20260101002300` if pending, `20260101002400`, `20260101002500`, run `supabase/seed.sql`, and verify with `scripts/verify-schema.sql`).
- **Orphaned job completion semantics:** When a referenced sighting row no longer exists, `detect-species.worker.ts` and `ingest-media.worker.ts` log once at `warn`, increment `wildlife_worker_orphaned_jobs_total`, delete orphaned staging objects best-effort, and return cleanly without throwing (completing the job with zero retry and avoiding dead-letter queue bloat after a data wipe).
- **Pillow `CVE-2026-137940` (`DEC-008`, review `2027-01-22`):** Unfixed on PyPI (`13.0.0` latest); monitored monthly by `.github/workflows/pillow-cve-check.yml`.
- **`setuptools==81.0.0` (3 advisories):** Capped `<82` by `speciesnet==5.0.5`. Build-time only.
- **Presigned GET download URLs in local Compose:** `S3_PUBLIC_ENDPOINT` applies only to presigned POST upload URLs; AWS production uses standard virtual-hosted S3 endpoints.
- **In-memory SSE counters:** Per-API-instance; move to Redis before horizontal API scaling.

---

## 4. GO / NO-GO Verdict

### **VERDICT: NO-GO (Pending `Full E2E` on `3d80701` + Owner Production Steps)**

Before declaring **GO** for production:
1. Confirm **Full E2E** completes green on [CI run 51123480843](https://github.com/devp1866/wildlife-research-data/actions/runs/51123480843) (`3d80701`).
2. Update cloud Supabase using [docs/runbook-cloud-db.md](docs/runbook-cloud-db.md) and confirm every row in [scripts/verify-schema.sql](scripts/verify-schema.sql) returns `PASS`.
3. Complete the post-wipe checklist: flush Redis (or run `queue:drain`), purge all S3 object versions and delete markers, rotate all production secrets/keys, verify `SENSITIVE_WHEN_STATUS_UNKNOWN=true`, enforce S3 Block Public Access + CORS + 1-day `staging/` lifecycle + IAM role, enable managed Redis >= 6.2 with TLS, PITR backups, and confirm `LICENSE` copyright holder name.
