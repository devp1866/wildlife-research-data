# Hardening Progress Log

**Base Commit:** `a8a3706` (`main`)
**Branch Note:** Staying on `main` per user instruction ("not now untill I specifically tell you" for `hardening/production-ready`).

## Phase 0 — Baseline

- Date: 2026-12-21
- Note: `node_modules` were already present in `apps/api` and `apps/web`, and `apps/ml-service/venv` already existed.

### Baseline Results

| Target | Command | Status | Notes |
| :--- | :--- | :--- | :--- |
| `apps/api` | `npx tsc --noEmit` | PASS | Exit 0 |
| `apps/api` | `npm run build` | PASS | Exit 0 |
| `apps/api` | `lint` / `typecheck` / `test` scripts | NOT CONFIGURED | No scripts in `apps/api/package.json` |
| `apps/web` | `npx tsc --noEmit` | PASS | Exit 0 |
| `apps/web` | `npm run lint` | FAIL | Exit 1 — 21 problems (17 errors, 4 warnings); listed below |
| `apps/web` | `npm run build` | FAIL | Exit 1 — `next/font/google` could not reach `fonts.googleapis.com` (offline sandbox) |
| `apps/ml-service` | `ruff check apps/ml-service` | FAIL | Exit 1 — 30 errors (22 auto-fixable) |
| `apps/ml-service` | `pytest` | NOT INSTALLED | Not present in `apps/ml-service/venv` |

### Baseline `apps/web` Lint Failures (Unmodified Pre-existing Issues)

- `app/(dashboard)/analytics/page.tsx:67:7` — `react-hooks/set-state-in-effect`
- `app/(dashboard)/map/map-view.tsx:42:3` — warning `@typescript-eslint/no-unused-vars` (`ShieldCheck`)
- `app/(dashboard)/map/map-view.tsx:527:36` — `@typescript-eslint/no-explicit-any`
- `app/(dashboard)/review/page.tsx:256:5` — `react-hooks/set-state-in-effect`
- `app/(dashboard)/review/page.tsx:374:22` — warning `@typescript-eslint/no-unused-vars` (`setProcessing`)
- `app/(dashboard)/review/page.tsx:412:5` — `react-hooks/set-state-in-effect`
- `app/(dashboard)/settings/projects/page.tsx:62:34, 63:33` — `@typescript-eslint/no-explicit-any`
- `app/(dashboard)/settings/projects/page.tsx:78:5` — `react-hooks/set-state-in-effect`
- `app/(dashboard)/settings/security/page.tsx:58:5` — `react-hooks/set-state-in-effect`
- `app/(dashboard)/tags/page.tsx:255:85, 255:109` — `react/no-unescaped-entities`
- `components/document-table-viewer.tsx:94:6` — warning `react-hooks/exhaustive-deps` (`withAuth`)
- `lib/query-cache.ts:21:48, 22:46, 45:63, 130:23, 160:21` — `@typescript-eslint/no-explicit-any`
- `lib/query-cache.ts:96:3` — `react-hooks/refs`
- `lib/query-cache.ts:182:7` — `react-hooks/set-state-in-effect`
- `lib/query-cache.ts:206:18` — warning `@typescript-eslint/no-unused-vars` (`err`)

### Environment Limitations Observed

- `docker`: not installed / not on `PATH`
- `supabase` CLI: not installed / not on `PATH`
- `ffmpeg`: not installed / not on `PATH`
- `gitleaks`, `semgrep`, `trivy`: not installed / not on `PATH`
- `redis-server.exe`: present at `C:\Program Files\Redis\redis-server.exe`, fails to run (`Illegal System DLL Relocation`)

## Completed Items

- [x] Phase 0.1 / 0.2 Baseline recorded
- [x] Phase 1.1 Replaced reversible coordinate obfuscation with HMAC-SHA256 `location-privacy.service.ts`, migration `016_location_privacy.sql`, `view_precise_location` permission key, full call-site replacement, and 11 passing unit + route-crawl tests (`vitest` + `supertest`).
- [x] Phase 1.2 Added `media-sanitizer.service.ts` (extract EXIF first, sanitize images via `sharp.rotate()` + re-encode + `exifr` zero-GPS check, honest MP4 `ffmpeg` handling), updated `uploadMedia`, added `apps/api/scripts/sanitize-existing-media.ts` (dry-run default, `--apply`), and passing JPEG GPS-strip tests.
- [x] Phase 1.3 Removed `public.sightings` from `supabase_realtime` (`017_remove_realtime_sightings.sql`), added Redis pub/sub SSE endpoint `GET /api/projects/:projectId/events` emitting only `{type, sightingId, status}`, migrated `explorer/page.tsx` and `map/map-view.tsx` to `@microsoft/fetch-event-source`, preserved `PresenceIndicator`.
- [x] Phase 1.4 Added `018_audit_chain_and_certificates.sql` (append-only SHA-256 hash-chained `sighting_audit_logs`, `pg_advisory_xact_lock`, UPDATE/DELETE triggers, dropped sighting/user FK cascades, `delete_project_cascade_rpc`, `verify_project_audit_chain`, `sightings.media_sha256`, `provenance_certificates`), Ed25519 + RFC 8785 signing in `audit.service.ts`, `GET /.well-known/cert-public-key`, `POST /api/certificates/verify`, honest UI/API copy, and unit tests. (Note: live Postgres trigger execution pending Postgres/Supabase availability.)
- [x] Phase 2.1 Added `019_timezones.sql` (`projects.timezone`, `cameras.timezone`), `utils/time.ts` (Luxon + `suncalc` + fallback flag), updated `exif.ts` (`reviveValues: false`), worker daylight triage, Camtrap DP ISO offsets, diel camera-local hours, web project/camera timezone fields, and TZ-independent unit tests.
- [x] Phase 2.2 Migrated Bull to BullMQ (`attempts: 5`, exponential backoff, idempotent `jobId = sightingId`, retention caps), extracted standalone `apps/api/src/worker.ts` (`RUN_WORKER_IN_API=true` opt-in), added 5-min stuck-sighting sweeper (>15 min), switched `express-rate-limit` to `rate-limit-redis`, lowered auth cache TTL to 60s, added SIGTERM graceful shutdown, and passing retry + sweeper unit tests.
- [x] Phase 2.3 Added presigned direct-to-S3 POST upload (`POST /sightings/upload-url`, `POST /sightings/confirm`, `ingest-media.worker.ts`), migrated `upload-dialog.tsx`, gated legacy multipart upload behind `ENABLE_LEGACY_MULTIPART_UPLOAD=true`, upgraded `multer@2.x` & `@aws-sdk/*`, switched S3 client to default credential chain + `S3_ENDPOINT`/`S3_FORCE_PATH_STYLE`, and added passing ingest tests.
- [x] Phase 2.4 Added `model_info` provenance (`detector` + `weights_sha256`, `classifier`) to ML `/detect`, `/classify`, `/analyze`, mapped to `sightings.metadata.model_provenance` and Camtrap DP `classificationMethod`/`classifiedBy`/`classificationTimestamp`, and pinned exact versions in `apps/ml-service/requirements.txt`.
- [x] Phase 2.5 Standardized internal ML auth on `ML_SERVICE_API_KEY` (legacy `API_KEY` accepted with deprecation warning), made ML service fail closed in production when unset, and defaulted bind host to `127.0.0.1`.
- [x] Phase 3.1 Added Zod-validated `apps/api/src/config.ts`, removed `JWT_SECRET` placeholder and RBAC test route `/api/projects/:projectId/data`, and added unit tests.
- [x] Phase 3.2 Added Zod validation middleware (`validate.middleware.ts`), shared schemas (`api.schemas.ts`), OpenAPI 3.1 spec generator (`openapi.ts`, served at `/docs` and `/openapi.json` only outside production), wired across write & core read routes, and added unit tests.
- [x] Phase 3.3 Replaced `console.*` and removed `winston` in favor of `pino` + `pino-http` (request ID propagation + secret redaction), removed synchronous `error.log` writer, added `GET /ready` (Redis, Supabase, S3, ML) and token-protected `GET /metrics` (`prom-client`), and added passing unit tests.
- [x] Phase 3.4 Added pre-refactor characterization tests, then split `sightings.controller.ts` into 7 cohesive modules under 500 lines each (`query` 387, `upload` 361, `legacy-upload` 251, `review` 488, `tags` 113, `ml` 207, `export` 468) + `export-helpers.service.ts` + thin backward-compatible barrel.
- [x] Phase 3.5 Added API security/RBAC/IDOR/diversity/burst/Camtrap DP tests (16 files, 62 tests passing; coverage gate PASSED: 83.62% stmts / 73.10% branch / 91.42% funcs / 85.74% lines), ML `pytest` suite (`5 passed, 1 slow deselected`), Web `vitest`+RTL (`AuthGuard`: `2 passed`), and Playwright smoke spec.
- [x] Phase 3.6 Moved all 20 migrations verbatim into timestamped `supabase/migrations/` (resolving duplicate `007` order), added `supabase/config.toml` + `supabase/seed.sql`, retired `apps/api/src/db/fresh_setup.sql` (upgrade fixture preserved at git commit `a8a3706`). (Live DB migration run: NOT RUN — Docker/Supabase CLI unavailable on host.)
- [x] Phase 3.7 Replaced hardcoded `localhost:3001` rewrite in `next.config.ts` with `API_INTERNAL_URL`, enabled `output: 'standalone'`, bundled Leaflet marker icons in `apps/web/public/leaflet/`, removed `unpkg.com` from CSP, and logged middleware auth decision (`DEC-006`).
- [x] Phase 4.1 Configured root npm workspaces (`apps/api`, `apps/web`), `engines: { node: '>=20.0.0' }`, unified scripts (`dev`, `build`, `lint`, `typecheck`, `test`, `test:coverage`, `db:migrate`, `db:reset`, `compose:up`, `demo`), and removed broken root scripts.
- [x] Phase 4.2 Added multi-stage non-root Dockerfiles (`api`, `worker`, `web`, `ml-service` CPU torch + named cache volume), `docker-compose.yml` (`redis:7`, `minio`, `minio-init`, internal-only `ml-service`, `api`, `worker`, `web`), `.dockerignore`, `Makefile`, `scripts/generate-sample-images.mjs`, `scripts/seed-demo.mjs`, `scripts/smoke.sh`, and updated root `.env.example`. (Note: Docker image build NOT RUN locally — Docker unavailable on host.)
- [x] Phase 4.3 Added `.github/workflows/ci.yml` (`api`, `web`, `ml`, `docker-build` jobs), tightened `.github/workflows/security.yml` (`npm audit --audit-level=high`, Trivy blocking on HIGH/CRITICAL), pinned every action by immutable commit SHA, and added `.github/dependabot.yml`.
- [x] Phase 4.4 Rewrote `README.md` (verified SpeciesNet `2,000+` labels, Next.js `^16.4.6`, removed `zero-dependency EXIF` & overstated regulatory language, added mermaid diagram & env table), added `LICENSE` (MIT, provisional holder `devp1866`), `THIRD_PARTY_NOTICES.md` (verified package metadata), `SECURITY.md`, `CONTRIBUTING.md`, `docs/threat-model.md`, `docs/data-protection.md`, `docs/deployment.md`, `docs/adr/`, fixed `10,000+` on `apps/web/app/page.tsx`, and moved AI working notes to `docs/internal/`.
- [x] Phase 5 Verification & `DEPLOYMENT_READINESS.md` written:
  - Fixed `apps/api` `npm audit` HIGH (`GHSA-2756-j7rr-9464` Zip Slip) via `overrides.unzipper: "^0.12.5"` (now 0 HIGH/CRITICAL, 8 moderate; `exceljs` XLSX test passes).
  - Reduced `apps/ml-service` `pip-audit` from 122 vulns (6 pkgs) to 3 vulns (1 pkg: `setuptools==81.0.0`, capped `<82` by `speciesnet==5.0.5`) by pinning `starlette==1.3.1`, `python-multipart==0.0.37`, `Pillow==13.0.0`, `gradio==6.34.0` (verified `app.main`, `PytorchWildlife`, `speciesnet`, `ruff`, and `pytest` pass).
  - Added `--workspaces=false` to `npm ci` / `npm audit` in `.github/workflows/ci.yml` and `.github/workflows/security.yml`.
  - Fixed Ruff issues in `apps/ml-service` and ESLint `any` in `apps/web/components/__tests__/auth-guard.test.tsx`.
  - Verified `apps/web` production `next build` (`WEB_BUILD=0`, standalone output present) and prod fail-closed startup on both `api` and `ml-service`.
  - Recorded honest **NO-GO** verdict and all `NOT RUN` checks (Docker, Supabase CLI, live Postgres/Redis/MinIO/Compose/E2E/gitleaks/semgrep/trivy/screenshots) in `DEPLOYMENT_READINESS.md`.
