# Deployment Readiness Report

**Repository:** `wildlife-research-data`
**Base Commit:** `a8a3706` (`main`)
**Branch Status:** Strictly on `main` (zero new branches or PRs created; see `git log` for per-item commits).
**Date:** 2026-12-22
**Final Verdict:** **NO-GO** (all 6 follow-up issues are fixed, JS/TS/ML unit/build/lint gates pass, and Pillow `CVE-2026-137940` is formally risk-accepted under `DEC-008` until `2027-01-22`, but `docker compose up --build --wait`, the new E2E smoke test, `supabase db reset`, `supabase test db` (pgTAP), `gitleaks`, `semgrep`, and `trivy` are `NOT RUN` locally because those binaries are not installed on this host).

---

## 1. Follow-Up Fixes Landed in This Pass (one commit each on `main`)

| # | Commit | Issue & Resolution |
| :--- | :--- | :--- |
| 1 | `b5a364b` | **Camera-less fuzz seed:** Snapped camera-less coordinates in `getPlaceFuzzSeed` to a coarse grid (`OBFUSCATION_GRID_DEG`, default `0.05°`) using `cell:<i>,<j>` as the HMAC seed while still applying the offset to the true point. Added 1,000-sighting Gaussian jitter tests (`sigma = 10 m` and `30 m`), same-cell offset test, and determinism checks. |
| 2 | `01899c6` | **Camera sensitivity trigger performance:** Added additive migration `supabase/migrations/20260101002200_camera_sensitivity_trigger_perf.sql` (covering index `idx_sightings_camera_species (camera_id, species_id)`, O(1) `INSERT` fast path setting `has_sensitive_species = true` only when the inserted row's species is sensitive, keeping full recompute only on `DELETE` or `UPDATE OF camera_id, species_id`) plus standalone `scripts/db-tests.sql` (5,000-insert scaling + correctness check). |
| 3 | `3d6188d` | **MP4 metadata post-check:** Added `-map_metadata:s:v -1 -map_metadata:s:a -1` to `ffmpeg` args and post-verified outputs with `ffprobe -v error -show_entries format_tags:stream_tags -of json`, rejecting with HTTP `415` (`VIDEO_SANITIZATION_UNAVAILABLE`) on any tag matching `location|gps|xyz|ISO6709|geo` (case-insensitive) or on `ffprobe` failure. Unit-tested with mocked `ffprobe` outputs (format-level ISO6709, stream-level `©xyz`, clean pass). `ffprobe` ships in Alpine's `ffmpeg` package installed in both `apps/api/Dockerfile` and `apps/api/Dockerfile.worker`. |
| 4 | `07143ce` | **Real end-to-end CI:** Removed `SKIP_READY_CHECK` from `scripts/smoke.sh` (`/ready` must return HTTP `200`), added `scripts/e2e-smoke.mjs` (creates real researcher & viewer users, project & camera with timezone, uploads 2 GPS-tagged JPEGs via presigned POST asserting no `http://minio:9000` leak, waits for ingest worker, asserts stored S3 JPEG has zero GPS EXIF via `exifr`, asserts viewer receives identical fuzzed points across camera & sightings while researcher gets exact coords, verifies Ed25519 provenance certificate + audit chain, and checks DB blocks `UPDATE`/`DELETE` on `sighting_audit_logs`), and replaced `compose-smoke` with `compose-e2e` using `supabase/setup-cli` (`v1.7.3` SHA-pinned). |
| 5 | `7ffe926` | **DB test harness (pgTAP):** Added `supabase/tests/001_security_and_triggers.sql` (14 assertions: audit `UPDATE`/`DELETE` blocked, sighting delete preserves audit rows, `verify_project_audit_chain`, species sensitivity trigger, camera flag trigger, `delete_project_cascade_rpc`) and `supabase/tests/002_camera_trigger_perf.sql` (5,000 non-sensitive inserts linearity test), and wired `supabase test db` into CI `compose-e2e`. |
| 6 | `3ff20d1` | **Cleanups:** Replaced all 3 bare `// eslint-disable-next-line` comments (`sighting-comments.tsx`, `project-settings-panel.tsx` fixed with `queueMicrotask` + cancellation; `explorer/page.tsx` named `react-hooks/incompatible-library`); inspected real `CVE-2026-137940` advisory text and recorded formal temporary risk acceptance (`DEC-008`, review date `2027-01-22`) in [docs/DECISIONS.md](docs/DECISIONS.md); added `ARG BAKE_WEIGHTS=0` to `apps/ml-service/Dockerfile` (`--build-arg BAKE_WEIGHTS=1` pre-downloads MegaDetector V6 & SpeciesNet weights for air-gapped production). |

---

## 2. Final Verification Matrix (2026-12-22)

Every row reflects actual command execution in this session (or `NOT RUN` with the exact host limitation).

| Check | Command | Status | Evidence / Reason |
| :--- | :--- | :--- | :--- |
| Clean workspace install | `npm ci` | **PASS** | Exit 0 (`added 916 packages, audited 919 packages`). |
| Root typecheck | `npm run typecheck` | **PASS** | Exit 0 (`@wildlife/api` + `web`). |
| Root lint (API + Web) | `npm run lint` | **PASS** | Exit 0 (`tsc --noEmit` + `eslint` — 0 errors, 0 warnings, 0 bare `eslint-disable-next-line`). |
| API tests + coverage (`>= 70%`) | `npm run test:coverage` | **PASS** | Exit 0 — **17/17 test files, 70/70 tests passed**; **84.14% Stmts / 72.31% Branch / 92.3% Funcs / 86.21% Lines**. |
| Web unit tests | `npm run test --workspace=web` | **PASS** | Exit 0 — **1/1 file, 2/2 tests passed** (`AuthGuard`). |
| API build | `npm run build --workspace=@wildlife/api` | **PASS** | Exit 0 (`tsc`). |
| Web production build | `npm run build --workspace=web` | **PASS** | Exit 0 (Next.js `16.4.6` Turbopack, 29/29 static pages). |
| ML lint | `ruff check apps/ml-service/app apps/ml-service/tests` | **PASS** | Exit 0 (`All checks passed!`). |
| ML unit tests | `pytest apps/ml-service` | **PASS** | Exit 0 (`5 passed, 1 deselected`, 2 upstream deprecation warnings). |
| Root `npm audit` (HIGH/CRITICAL gate) | `npm audit --audit-level=high` | **PASS** | Exit 0 — **0 HIGH, 0 CRITICAL** (6 moderate: transitive `minimatch`, `semver`, `uuid`). |
| ML `pip-audit` (raw) | `python -m pip_audit -r apps/ml-service/requirements.txt` | **FAIL** | Exit 1 — **4 advisories in 2 packages**: `pillow==13.0.0` (`CVE-2026-137940`, Medium `ImageMath` `INT32_MIN / -1` DoS on crafted TIFF; no `13.1.0` on PyPI yet; **risk-accepted in `DEC-008`, review `2027-01-22`**) and `setuptools==81.0.0` (3 advisories capped `<82` by `speciesnet==5.0.5`). |
| `docker compose up --build --wait` | `docker compose up --build --wait` | **NOT RUN** | `docker` is not installed / not on `PATH` on this host. |
| Real E2E (`scripts/smoke.sh` + `scripts/e2e-smoke.mjs`) | `./scripts/smoke.sh` | **NOT RUN** | `docker` and `supabase` CLI are not installed / not on `PATH` on this host. Syntax checked via `node --check scripts/e2e-smoke.mjs` (exit 0). |
| `supabase db reset` + `supabase test db` (pgTAP) | `supabase db reset && supabase test db` | **NOT RUN** | `supabase` and `docker` are not installed / not on `PATH` on this host. |
| `scripts/db-tests.sql` (5,000-insert check) | `psql ... -f scripts/db-tests.sql` | **NOT RUN** | No running Postgres/Supabase instance or `psql` available locally. |
| Live `ffmpeg`/`ffprobe` MP4 strip | Upload real GPS-tagged MP4 in worker container | **NOT RUN** | `ffmpeg` and `ffprobe` are not installed on this host (mocked `ffmpeg`/`ffprobe` unit tests pass). |
| `gitleaks` / `semgrep` / `trivy` | Local CLI runs | **NOT RUN** | None of `gitleaks`, `semgrep`, `trivy` are installed on this host (all configured in `.github/workflows/security.yml`). |

---

## 3. Exact Commands to Run on a Docker/Supabase Host (or in GitHub Actions)

```bash
# 1. Start Supabase, apply all migrations (including 20260101002200), and run pgTAP + 5k perf test
supabase start
supabase db reset
supabase test db
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -v ON_ERROR_STOP=1 -f scripts/db-tests.sql

# 2. Bring up Docker Compose stack wired to local Supabase and run full E2E
#    Populate .env with keys from `supabase status -o env` (SUPABASE_URL=http://host.docker.internal:54321,
#    NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321, S3_PUBLIC_ENDPOINT=http://127.0.0.1:9000)
docker compose up --build -d --wait --wait-timeout 240
SUPABASE_URL=http://127.0.0.1:54321 SUPABASE_ANON_KEY=<anon> SUPABASE_SERVICE_ROLE_KEY=<service_role> \
  DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres ./scripts/smoke.sh

# 3. Optional air-gapped ML image build with baked weights
docker build --build-arg BAKE_WEIGHTS=1 -t wildlife-ml:airgap ./apps/ml-service

# 4. Security scanners (also run automatically in .github/workflows/security.yml)
gitleaks detect --source . -v
semgrep --config p/owasp-top-ten --config p/typescript --config p/python --config p/nextjs --config p/express .
trivy fs --severity HIGH,CRITICAL --exit-code 1 .
```

---

## 4. Known Limitations & Open Actions

- **Pillow `CVE-2026-137940` (`DEC-008`, review `2027-01-22`):** Unpatched on PyPI as of 2026-12-22 (`13.0.0` is latest; fix lands in `13.1.0`). Service never invokes `PIL.ImageMath`, rejects TIFFs, and only receives images re-encoded by `sharp` behind `ML_SERVICE_API_KEY`. CI `pip-audit` still reports it intentionally until `13.1.0` releases or owner decides to pass `--ignore-vuln CVE-2026-137940`.
- **`setuptools==81.0.0` (3 advisories):** Capped `<82` by `speciesnet==5.0.5` (and `5.0.6`). Build-time only.
- **Presigned GET download URLs in local Compose:** `S3_PUBLIC_ENDPOINT` applies **only** to presigned POST upload URLs (per spec); `getPresignedDownloadUrl` signs against `S3_ENDPOINT`. Production AWS S3 uses standard virtual-hosted endpoints so both match automatically.
- **In-memory SSE connection counters:** Per-API-instance; move counters to Redis if scaling `api` horizontally.
- **Camera-less grid boundary note:** Points sitting right across a `0.05°` cell boundary fall into adjacent cells; cameras always use `place:${camera_id}` and never have this boundary.

---

## 5. GO / NO-GO Verdict

### **VERDICT: NO-GO (Pending Live CI / Staging Execution)**

Codebase fixes, unit/coverage tests, builds, lint, and root `npm audit` are green, and `CVE-2026-137940` has a documented risk acceptance (`DEC-008`). Remaining gates before **GO**:
1. Push `main` and confirm GitHub Actions (`ci.yml` including `compose-e2e` + `supabase test db`, and `security.yml`) run green (noting `ml` `pip-audit` will stay red on `CVE-2026-137940` until Pillow `13.1.0` ships on PyPI or you explicitly add `--ignore-vuln CVE-2026-137940` per `DEC-008`).
2. Confirm `20260101002200_camera_sensitivity_trigger_perf.sql` is applied in production Supabase.
3. Complete manual cloud/secret steps (rotate keys, set production secrets, S3 Block Public Access + CORS + 1-day `staging/` lifecycle rule + IAM role, managed Redis >= 6.2 with TLS, PITR backups, confirm `LICENSE` copyright holder).
