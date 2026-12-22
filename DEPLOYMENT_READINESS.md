# Deployment Readiness Report

**Repository:** `wildlife-research-data`
**Base Commit:** `a8a3706` (`main`)
**Branch Status:** Strictly on `main` (HEAD after defect fixes: `a84788a` + this report commit). Zero new branches or PRs created.
**Date:** 2026-12-22
**Final Verdict:** **NO-GO** (all 7 verified defects are fixed and unit/build/lint/audit gates pass for JS/TS, but `pip-audit` now fails on unpatched `pillow==13.0.0` `CVE-2026-137940`, and live Docker Compose, `scripts/smoke.sh`, Supabase `db reset`, live audit trigger tests, `gitleaks`, `semgrep`, and `trivy` are `NOT RUN` locally because those binaries are not installed on this host).

---

## 1. Defects Fixed in This Pass (one commit each on `main`)

| # | Commit | Defect & Resolution |
| :--- | :--- | :--- |
| 1 | `58093be` | **Location privacy averaging attack:** Switched `location-privacy.service.ts` and all call sites (`map.controller.ts`, `camtrap-dp.service.ts`, `sightings-export.controller.ts`, `sightings-query.controller.ts`, `sightings-review.controller.ts`, `sightings-upload.controller.ts`) to a stable per-place HMAC seed (`place:${camera_id}` or `place:${lat.toFixed(4)},${lng.toFixed(4)}`). Camera markers share the exact same seed. Added 1,000-sighting averaging test + cross-endpoint consistency assertions (map, GeoJSON, Camtrap DP zip, certificate bbox). |
| 2 | `eca0b66` | **Sensitive species flag gap:** Added `supabase/migrations/20260101002000_species_sensitive_trigger.sql` (`BEFORE INSERT OR UPDATE OF conservation_status` trigger setting `is_sensitive = true` for `CR`/`EN`/`VU`, never flipping `true` to `false`, plus idempotent backfill) and updated `taxonomy.service.ts` insert & enrich paths. Added `taxonomy-sensitivity.test.ts`. |
| 3 | `11b8a16` | **Docker Compose:** Gave `worker` and `ml-service` outbound egress (`frontend` network, zero published ports on `ml-service`, documented weights-volume vs baked-image trade-off), added `ml-service` healthcheck, added `extra_hosts: host.docker.internal:host-gateway` for `supabase start`, added `S3_PUBLIC_ENDPOINT` (default `http://localhost:9000`, used ONLY for browser presigned POST URLs) to `config.ts`, `storage.service.ts`, `.env.example`, `apps/api/.env.example`, added `MINIO_API_CORS_ALLOW_ORIGIN` on `minio`, fixed `web` build arg to `NEXT_PUBLIC_SUPABASE_URL`, and documented MinIO CORS + `supabase start` in [docs/deployment.md](docs/deployment.md). |
| 4 | `ba296e5` | **CI:** Verified all 21 web ESLint errors/warnings fixed cleanly (commit `fdce76f`, zero blanket `eslint-disable` comments), matched CI Python minor version (`3.11`) to `apps/ml-service/Dockerfile`, updated `scripts/smoke.sh` with opt-in `SKIP_READY_CHECK=1`, and added `compose-smoke` job (`docker compose up --build -d --wait --wait-timeout 240` + `./scripts/smoke.sh` + `ml-service /health`). |
| 5 | `08e52ca` | **Certificate persistence:** Updated `generateProjectProvenanceCertificate` in `audit.service.ts` to check the `provenance_certificates` insert error and throw `APIError(..., 'CERTIFICATE_PERSIST_FAILED', 500)` without returning the certificate. Added failing-insert unit test. |
| 6 | `4ac6606` | **Video GPS:** Installed `ffmpeg` (`apk add --no-cache ffmpeg`) in both `apps/api/Dockerfile` and `apps/api/Dockerfile.worker`. Updated `media-sanitizer.service.ts`, `sightings-upload.controller.ts`, and `ingest-media.worker.ts` to reject MP4 uploads with HTTP `415` (`VIDEO_SANITIZATION_UNAVAILABLE`) when `ffmpeg` is unavailable. Added unit tests. |
| 7 | `a84788a` | **Housekeeping:** Deleted `apps/api/src/db/migrations/` and `apps/api/src/db/reset_database.sql` (and updated doc/test references so `supabase/migrations/` is the single source of truth); consolidated single root `package-lock.json` (hoisted `overrides`, upgraded `papaparse` to `^5.7.1` to clear `GHSA-2m3w-6mh6-8j3w`, updated Dockerfiles/CI/security/dependabot); added `supabase/migrations/20260101002100_camera_has_sensitive_species.sql` (trigger-maintained `cameras.has_sensitive_species`) and replaced `getSensitiveCameraIds`'s full-table scan; capped concurrent SSE streams per user (default `5`) and per project (default `100`) with single-fire cleanup. |

---

## 2. Final Verification Matrix (2026-12-22)

Every row reflects actual command output from this run (or `NOT RUN` with the exact host limitation).

| Check | Command | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- |
| Clean workspace install | `npm ci` | **PASS** | Exit 0 (`added 916 packages, audited 919 packages`). |
| Dockerfile workspace installs (dry-run) | `npm ci --workspace=@wildlife/api --include-workspace-root=false --dry-run` and `web` | **PASS** | Exit 0 (`NPM_CI_API_DF=0`, `NPM_CI_WEB_DF=0`). |
| Root typecheck | `npm run typecheck` | **PASS** | Exit 0 (`@wildlife/api` + `web`). |
| Root lint (API + Web) | `npm run lint` | **PASS** | Exit 0 (`tsc --noEmit` + `eslint` — 0 errors, 0 warnings). |
| API tests + coverage (`>= 70%`) | `npm run test:coverage` | **PASS** | Exit 0 — **17/17 test files, 68/68 tests passed**; **82.13% Stmts / 72.3% Branch / 90.41% Funcs / 84.07% Lines**. |
| Web unit tests | `npm run test --workspace=web` | **PASS** | Exit 0 — **1/1 test file, 2/2 tests passed** (`AuthGuard`). |
| API build | `npm run build --workspace=@wildlife/api` | **PASS** | Exit 0 (`tsc`). |
| Web production build | `npm run build --workspace=web` | **PASS** | Exit 0 (`next build`, Next.js `16.4.6` Turbopack, 29 static routes; monorepo standalone output verified at `apps/web/.next/standalone/apps/web/server.js`). |
| ML lint | `ruff check apps/ml-service/app apps/ml-service/tests` | **PASS** | Exit 0 (`All checks passed!`). |
| ML unit tests | `pytest apps/ml-service` | **PASS** | Exit 0 (`5 passed, 1 deselected`, 2 upstream deprecation warnings). |
| Root `npm audit` (HIGH/CRITICAL gate) | `npm audit --audit-level=high` | **PASS** | Exit 0 — **0 HIGH, 0 CRITICAL** (6 moderate: transitive `minimatch`, `semver`, `uuid`). `papaparse` upgraded to `^5.7.1` to resolve `GHSA-2m3w-6mh6-8j3w`. |
| ML `pip-audit` (raw) | `python -m pip_audit -r apps/ml-service/requirements.txt` | **FAIL** | Exit 1 — **4 vulnerabilities in 2 packages**: `pillow==13.0.0` (`CVE-2026-137940`, **no fix version released yet**; PyPI latest is `13.0.0`) and `setuptools==81.0.0` (3 advisories capped `<82` by `speciesnet==5.0.5`). |
| ML `pip-audit` (with CI setuptools ignores) | `python -m pip_audit -r apps/ml-service/requirements.txt --ignore-vuln PYSEC-2026-3447 --ignore-vuln GHSA-xmj3-9gf7-h52w` | **FAIL** | Exit 1 — **1 unpatched vulnerability**: `pillow==13.0.0` (`CVE-2026-137940`). Not suppressed silently; requires upstream Pillow patch or risk acceptance. |
| Docker Compose build & runtime smoke | `docker compose up --build --wait` + `./scripts/smoke.sh` | **NOT RUN** | `docker` is not installed / not on `PATH` on this host. (Configured in `.github/workflows/ci.yml` job `compose-smoke`.) |
| Supabase reset & empty DB migrations | `supabase db reset` | **NOT RUN** | `supabase` and `docker` are not installed / not on `PATH` on this host. |
| Live Postgres audit & sensitivity triggers | SQL tests against Postgres/Supabase | **NOT RUN** | No running Postgres/Supabase instance or CLI on this host. |
| `ffmpeg` runtime MP4 stripping | Upload real GPS-tagged MP4 in worker container | **NOT RUN** | `ffmpeg` is not installed on this host (fail-closed HTTP `415` rejection verified in unit test; `ffmpeg` is installed in both `apps/api/Dockerfile` and `apps/api/Dockerfile.worker`). |
| `gitleaks` | `gitleaks detect` | **NOT RUN** | `gitleaks` is not installed / not on `PATH` on this host (configured in `.github/workflows/security.yml`). |
| `semgrep` | `semgrep ci` | **NOT RUN** | `semgrep` is not installed / not on `PATH` on this host (configured in `.github/workflows/security.yml`). |
| `trivy` | `trivy fs .` | **NOT RUN** | `trivy` is not installed / not on `PATH` on this host (configured in `.github/workflows/security.yml`). |

---

## 3. Exact Commands for Owner to Run (Where Local Tools Are Missing)

Run these on a machine with Docker Desktop / Linux Docker Engine + Supabase CLI installed (or via GitHub Actions on push to `main`):

```bash
# 1. Start local Supabase & verify all 22 migrations from empty DB
supabase start
supabase db reset

# 2. Verify append-only audit triggers, species sensitivity trigger, and camera flag trigger
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -c "
  -- UPDATE on sighting_audit_logs must FAIL
  DO \$\$ BEGIN
    UPDATE public.sighting_audit_logs SET reason = 'tamper' WHERE id = (SELECT id FROM public.sighting_audit_logs LIMIT 1);
    RAISE EXCEPTION 'FAIL: audit UPDATE succeeded';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: audit UPDATE blocked (%)', SQLERRM; END \$\$;
  -- DELETE without app.allow_audit_purge must FAIL
  DO \$\$ BEGIN
    DELETE FROM public.sighting_audit_logs WHERE id = (SELECT id FROM public.sighting_audit_logs LIMIT 1);
    RAISE EXCEPTION 'FAIL: audit DELETE succeeded';
  EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS: audit DELETE blocked (%)', SQLERRM; END \$\$;
  -- Chain verification
  SELECT id, public.verify_project_audit_chain(id) FROM public.projects LIMIT 5;
"

# 3. Full Docker Compose stack + smoke check (with Supabase running)
cp .env.example .env   # populate keys from supabase status + generated secrets
docker compose up --build --wait
./scripts/smoke.sh

# 4. Local security scanners (also enforced automatically in .github/workflows/security.yml)
gitleaks detect --source . -v
semgrep --config p/owasp-top-ten --config p/typescript --config p/python --config p/nextjs --config p/express .
trivy fs --severity HIGH,CRITICAL --exit-code 1 .
```

---

## 4. Known Limitations & Mitigations

- **`pillow==13.0.0` (`CVE-2026-137940`, no fix released yet):** Latest version on PyPI is `13.0.0`. Mitigated partially because `ml-service` publishes no host ports, requires `ML_SERVICE_API_KEY`, and receives images already validated/re-encoded by `sharp` in `api`/`worker` (never raw untrusted client uploads). Upgrade immediately when upstream Pillow publishes a fix; note CI `pip-audit` will fail until fixed or explicitly risk-accepted.
- **`setuptools==81.0.0` (3 advisories):** Capped `<82` by `speciesnet==5.0.5` (and latest `5.0.6`). Build-time only, not invoked at inference request time.
- **API/Web moderate npm advisories (6 moderate, 0 high/critical):** Transitive `minimatch`, `semver`, `uuid` where npm's only suggested fixes are breaking downgrades (`archiver@7.0.1`, `exceljs@3.4.0`).
- **In-memory SSE connection counters:** `userConnectionCounts` / `projectConnectionCounts` are per-API-instance; if horizontally scaling `api` to multiple replicas behind a load balancer, move counters to Redis.
- **Pending live-stack checks & manual cloud setup:** Rotate any previously exposed keys, generate real production secrets (`OBFUSCATION_SECRET`, `CERT_SIGNING_PRIVATE_KEY`, `ML_SERVICE_API_KEY`, `METRICS_TOKEN`), configure S3 Block Public Access + CORS + 1-day `staging/` lifecycle rule + least-privilege IAM role, enable PITR backups, provision managed Redis >= 6.2 with TLS, and confirm `LICENSE` copyright holder (`devp1866`).

---

## 5. GO / NO-GO Verdict

### **VERDICT: NO-GO**

Do not deploy to production until:
1. `pillow==13.0.0` `CVE-2026-137940` is patched upstream (or formally risk-accepted after reviewing the advisory's exploitability).
2. `docker compose up --build --wait`, `./scripts/smoke.sh` (without `SKIP_READY_CHECK`), `supabase db reset`, and the live Postgres trigger tests (audit UPDATE/DELETE blocks, sighting delete preserving audit rows, `verify_project_audit_chain`, species trigger, camera flag trigger) execute green on staging.
3. GitHub Actions (`ci.yml` including `compose-smoke` and `security.yml` Gitleaks/Semgrep/Trivy) run green on this commit, and all manual cloud/secret steps are completed.
