# Deployment Readiness Report

**Repository:** `wildlife-research-data`
**Base Commit:** `a8a3706` (`main`)
**Branch Status:** Staying on `main` per owner instruction (branch `hardening/production-ready` not yet created).
**Date:** 2026-12-21
**Final Verdict:** **NO-GO** (codebase hardening Phases 0–4 are complete and core unit/build checks pass, but live runtime/database/container/E2E verification, CI security scanners, `apps/web` baseline lint cleanup, and the remaining `setuptools<82` advisory in `apps/ml-service` are unresolved or `NOT RUN` in this local environment).

---

## 1. Phase 5 Verification Matrix

Every row reflects actual command execution in this session (or explicitly states `NOT RUN` with the exact environmental reason).

| # | Check | Command | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- | :--- |
| 1a | Clean install check (`apps/api`) | `npm --prefix apps/api ci --workspaces=false --dry-run` | **PASS** | Lockfile consistent (`up to date in 1s`; re-verified after `overrides.unzipper` update). |
| 1b | Clean install check (`apps/web`) | `npm --prefix apps/web ci --workspaces=false --dry-run` | **PASS** | Exit 0 (`up to date in 1s`). |
| 1c | Clean install (`apps/ml-service`, fresh venv) | `pip install -r apps/ml-service/requirements.txt` (fresh venv) | **NOT RUN** | Existing `apps/ml-service/venv` was upgraded in place rather than rebuilt from scratch (`torch` CPU wheels already cached there). `pip-audit -r` resolved `requirements.txt` cleanly in a fresh temporary environment. |
| 2a | API typecheck | `npm --prefix apps/api run typecheck` | **PASS** | Exit 0 (`tsc --noEmit`). |
| 2b | API tests + coverage gate (`>= 70%`) | `npm --prefix apps/api run test:coverage` | **PASS** | Exit 0 — **16/16 test files, 62/62 tests passed**; **83.62% Stmts / 73.1% Branch / 91.42% Funcs / 85.74% Lines**. Includes `location-redaction-crawl.test.ts` validating `.xlsx` output generated with `exceljs` + `unzipper@^0.12.5`. |
| 2c | API build | `npm --prefix apps/api run build` | **PASS** | Exit 0; `apps/api/dist/server.js` and `apps/api/dist/worker.js` present. |
| 2d | Web typecheck | `npx tsc --noEmit` (in `apps/web`) | **PASS** | Exit 0 (recorded in Phases 1–4; `apps/web` `next build` TypeScript stage also finished cleanly in 8.6s). |
| 2e | Web lint | `npm --prefix apps/web run lint` | **FAIL** | Pre-existing baseline: **21 problems (17 errors, 4 warnings)** listed in [HARDENING_PROGRESS.md](docs/HARDENING_PROGRESS.md). Not modified silently per Phase 0.2. New test file `auth-guard.test.tsx` was fixed and passes ESLint individually. |
| 2f | Web unit tests | `npm --prefix apps/web run test` | **PASS** | Exit 0 — **2/2 tests passed** (`AuthGuard`). |
| 2g | Web production build | `npm --prefix apps/web run build` | **PASS** | Exit 0 (Next.js `16.4.6` Turbopack, 29 static routes compiled; `apps/web/.next/standalone` present). |
| 2h | ML lint | `ruff check apps/ml-service/app apps/ml-service/tests` | **PASS** | Exit 0 — `All checks passed!`. |
| 2i | ML unit tests | `pytest apps/ml-service` | **PASS** | Exit 0 — `5 passed, 1 deselected` (`slow` marker), 2 upstream deprecation warnings. |
| 2j | ML dependency compatibility smoke | `import app.main; import PytorchWildlife; import speciesnet` | **PASS** | Exit 0 with `gradio==6.34.0`, `Pillow==13.0.0`, `python-multipart==0.0.37`, `starlette==1.3.1` (`app.main OK`, `PytorchWildlife + speciesnet import OK with Pillow 13.0.0`). Note: local venv has a stale `gradio-6.20.0` `.dist-info` warning in `pip check`; does not affect fresh installs. |
| 3a | Web `npm audit` (HIGH/CRITICAL gate) | `npm --prefix apps/web audit --workspaces=false --audit-level=high` | **PASS** | Exit 0 — **0 HIGH, 0 CRITICAL** (1 low, 1 moderate). |
| 3b | API `npm audit` (HIGH/CRITICAL gate) | `npm --prefix apps/api audit --workspaces=false --audit-level=high` | **PASS** | Exit 0 after adding `"overrides": { "unzipper": "^0.12.5" }` (eliminated 2 HIGH `GHSA-2756-j7rr-9464` Zip Slip). **8 moderate** remain (transitive `glob`, `minimatch`, `uuid` under `exceljs`/`archiver-utils`/`readdir-glob`; npm's only fix is a breaking downgrade to `exceljs@3.4.0` / `archiver@7.0.1`). |
| 3c | ML `pip-audit` | `python -m pip_audit -r apps/ml-service/requirements.txt` | **FAIL** | Exit 1 — reduced from **122 vulnerabilities (6 packages)** to **3 vulnerabilities (1 package)**: `setuptools==81.0.0` (`PYSEC-2026-3447` fix `83.0.0`, `GHSA-xmj3-9gf7-h52w` fix `84.1.0`). Blocked because `speciesnet==5.0.5` requires `setuptools<82`. See §3 Known Limitations. |
| 3d | Secret scan (`gitleaks`) | `gitleaks detect` | **NOT RUN** | `gitleaks` binary not installed / not on `PATH` (configured in [.github/workflows/security.yml](.github/workflows/security.yml)). |
| 3e | SAST (`semgrep`) | `semgrep ci` | **NOT RUN** | `semgrep` binary not installed / not on `PATH` (configured in [.github/workflows/security.yml](.github/workflows/security.yml)). |
| 3f | Filesystem scan (`trivy fs`) | `trivy fs .` | **NOT RUN** | `trivy` binary not installed / not on `PATH` (configured as blocking on `HIGH,CRITICAL` in [.github/workflows/security.yml](.github/workflows/security.yml)). |
| 4a | DB migrations on empty Supabase DB | `supabase db reset` / `supabase db push` | **NOT RUN** | `docker` and `supabase` CLI not installed / not on `PATH`. All 20 timestamped migrations live in `supabase/migrations/`. |
| 4b | DB upgrade path from legacy `fresh_setup.sql` | Apply `git show a8a3706:apps/api/src/db/fresh_setup.sql` then `supabase/migrations/` delta | **NOT RUN** | `docker` and `supabase` CLI not installed / not on `PATH`. |
| 4c | Live Postgres audit trigger & RPC checks | Execute UPDATE/DELETE/cascade RPC tests against Postgres | **NOT RUN** | No running Postgres/Supabase instance available locally (mocked unit/signature tests passed in `audit-and-certificate.test.ts`). |
| 5 | Docker Compose build & health | `docker compose up --build -d` | **NOT RUN** | `docker` not installed / not on `PATH`. |
| 6a | End-to-end smoke script & Playwright | `scripts/smoke.sh`, `apps/web/e2e/smoke.spec.ts` | **NOT RUN** | Requires live Supabase + Redis + MinIO + API + Worker + ML + Web stack (`C:\Program Files\Redis\redis-server.exe` also fails with `Illegal System DLL Relocation`). |
| 6b | Camtrap DP Frictionless validator | Validate exported `datapackage.json` with Frictionless CLI | **NOT RUN** | Requires live stack export (unit test checks schema structure and ISO 8601 offsets in `sequence-and-camtrap.test.ts`). |
| 6c | Worker kill / sweeper recovery & SSE cross-session live | Kill worker mid-job, trigger 2nd browser session | **NOT RUN** | Requires live Redis + Worker + API + Web stack (unit tests verify sweeper and pub/sub payloads in `worker-reliability.test.ts` and `events.service.test.ts`). |
| 7a | API prod fail-closed (missing secrets) | `NODE_ENV=production node apps/api/dist/server.js` (missing `OBFUSCATION_SECRET`, `CERT_SIGNING_PRIVATE_KEY`, `ML_SERVICE_API_KEY`) | **PASS** | Exit 1 (`API_PROD_EXIT=1`); logs structured JSON listing all 3 missing keys. |
| 7b | ML prod fail-closed (missing secret) | `ENV=production python -c "import app.main"` (missing `ML_SERVICE_API_KEY`) | **PASS** | Exit 1 (`ML_PROD_EXIT=1`); raises `RuntimeError: ML_SERVICE_API_KEY is required when ENV=production`. |
| 7c | Prod startup with all secrets -> `/ready` green | Start API + ML + Redis + S3 + Supabase and `GET /ready` | **NOT RUN** | No live Redis/Supabase/MinIO/ML stack running on host. |
| 8 | README screenshots | Browser capture into `docs/screenshots/` | **NOT RUN** | Requires running demo stack (`npm run demo`). |

> Note: `scripts/generate-sample-images.mjs` was executed successfully during Phase 4.2 and generated synthetic sample JPEGs in git-ignored `demo-samples/`.

---

## 2. Manual Steps Required (Owner Only)

Before any production rollout, the repository owner must complete:

1. **Rotate any previously exposed or shared credentials** (Supabase service-role key, anon key, AWS keys, Redis password, any API keys used before hardening).
2. **Generate and store real production secrets** (never commit them; see [docs/deployment.md](docs/deployment.md)):
   - `OBFUSCATION_SECRET` (>= 32 random bytes, hex/base64)
   - `CERT_SIGNING_PRIVATE_KEY` (Ed25519 PKCS#8 PEM, JSON-escaped for single-line env)
   - `ML_SERVICE_API_KEY` (>= 32 random bytes, identical on `api`, `worker`, and `ml-service`)
   - `METRICS_TOKEN` (optional, enables `GET /metrics`)
   - `ALLOWED_ORIGINS` (exact production web origin(s), no wildcards)
   - `TRUST_PROXY_HOPS` (match reverse-proxy count, e.g., `1`)
3. **Supabase Dashboard & DB Verification** (after running `supabase db push`):
   - Confirm RLS is enabled on all `public.*` tables and **zero manual/public policies** exist.
   - Confirm `public.sightings` is **NOT** in the `supabase_realtime` publication and `REPLICA IDENTITY` is `DEFAULT`.
   - Test `audit` triggers live: UPDATE on `sighting_audit_logs` fails; DELETE fails unless inside `delete_project_cascade_rpc`; deleting a sighting preserves its audit row; `verify_project_audit_chain` returns valid.
   - Enable automated daily backups / Point-in-Time Recovery (PITR).
4. **AWS S3 Production Configuration** (use IAM role / default credential chain — no static keys):
   - Block all 4 **Public Access** settings.
   - Apply the **CORS policy** from [docs/deployment.md](docs/deployment.md) scoped to your production origin for direct presigned POST uploads.
   - Add a **1-day lifecycle expiration rule** on prefix `projects/*/staging/` for aborted uploads.
   - Scope IAM policy (`s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:ListBucket`) strictly to the single bucket ARN.
   - Run `npx ts-node apps/api/scripts/sanitize-existing-media.ts` (dry-run first, then `--apply` after backup) if historical objects contain EXIF GPS tags.
5. **Managed Redis >= 6.2**:
   - Provision TLS-enabled, authenticated Redis >= 6.2 (required by BullMQ) with AOF persistence / managed backups.
6. **Domain, TLS & Reverse Proxy**:
   - Terminate TLS in front of `web` (`:3000`) and `api` (`:3001`).
   - Disable buffering (`proxy_buffering off;`) on `/api/projects/*/events` for SSE live updates.
   - Keep `ml-service` (`:8000`), `redis` (`:6379`), and `minio` console (`:9001`) strictly private/internal.
7. **License & Branch Confirmation**:
   - Confirm the copyright holder name in [LICENSE](LICENSE) (currently set to `devp1866` from `git config user.name`).
   - Instruct when to create/push branch `hardening/production-ready` (all commits are currently on `main` since `a8a3706`).
8. **Run CI & Live Verification**:
   - Push to GitHub to run [.github/workflows/ci.yml](.github/workflows/ci.yml) and [.github/workflows/security.yml](.github/workflows/security.yml) (Gitleaks, Semgrep, Trivy, Docker builds).
   - Run full live smoke checklist (`scripts/smoke.sh`, Playwright E2E, Frictionless Camtrap DP validator, worker kill/sweeper test, viewer vs researcher coordinate check, certificate tamper test) against staging, and capture screenshots into `docs/screenshots/`.

---

## 3. Known Limitations

- **`setuptools==81.0.0` (3 advisories in `pip-audit`):** `speciesnet==5.0.5` enforces `setuptools<82`, preventing an immediate upgrade to `setuptools>=83.0.0` / `84.1.0`. Mitigated partially because `ml-service` runs on an internal-only Docker network behind `ML_SERVICE_API_KEY`, receives images already validated/re-encoded via `sharp`, and does not invoke `setuptools` at request time. Revisit when `speciesnet` relaxes the cap.
- **API moderate npm advisories (8 moderate, 0 high/critical):** Transitive `glob`, `minimatch`, and `uuid` inside `exceljs` / `archiver-utils` / `readdir-glob`. npm's only suggested fix is a breaking downgrade (`exceljs@3.4.0` / `archiver@7.0.1`).
- **MP4 metadata stripping:** `ffmpeg` is not installed on this host (and not yet added to the Node API/worker Alpine images). Without `ffmpeg`, MP4 uploads log a warning and record `metadata.media_metadata_stripped = false` with an explicit `media_sanitization_note`. Install `ffmpeg` in the worker container image if video GPS stripping is required.
- **`apps/web` pre-existing lint issues:** 21 baseline ESLint problems (17 errors, 4 warnings) remain in untouched files (documented in [docs/HARDENING_PROGRESS.md](docs/HARDENING_PROGRESS.md)).
- **Client-side auth guard (`DEC-006`):** Next.js middleware redirect is deferred because authentication uses `@supabase/supabase-js` `localStorage` sessions rather than `@supabase/ssr` HTTP-only cookies.
- **Legacy `multer@2.5.0` retained for `documents/upload` (`DEC-007`):** Only sighting media uploads have been migrated to presigned direct-to-S3 POST. The old `/sightings/upload` multipart endpoint returns `410 Gone` unless `ENABLE_LEGACY_MULTIPART_UPLOAD=true`.
- **Docker Compose / fresh venv / screenshots unverified locally:** Host lacks `docker`, `supabase` CLI, `ffmpeg`, `gitleaks`, `semgrep`, `trivy`, and a working local `redis-server.exe`.

---

## 4. GO / NO-GO Verdict

### **VERDICT: NO-GO (Pending Staging Verification & Owner Action)**

**Why NO-GO right now:**
- Live Postgres migrations (both empty DB and legacy `fresh_setup.sql` upgrade path) and append-only audit trigger/RPC tests have **NOT** been executed against Postgres/Supabase.
- `docker compose up --build -d`, `GET /ready` with all services live, `scripts/smoke.sh`, Playwright E2E, Frictionless Camtrap DP validation, worker kill/sweeper recovery, and cross-session SSE delivery have **NOT** been executed.
- `gitleaks`, `semgrep`, and `trivy fs` have **NOT** been executed.
- `pip-audit` still exits `1` due to `setuptools==81.0.0` (3 advisories capped by `speciesnet==5.0.5`).
- `apps/web` `npm run lint` still exits `1` due to 21 pre-existing baseline issues.
- Real production secrets, Supabase dashboard checks, S3 CORS/public-access block/lifecycle rules, and key rotation have not been applied yet.

**Path to GO:** Complete §2 (owner cloud/secret setup + CI green run), execute the `NOT RUN` rows in §1 against a staging stack, resolve or formally risk-accept the `setuptools<82` advisory and `apps/web` baseline lint errors, and re-sign this report.
