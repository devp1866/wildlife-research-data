# Wildlife Research Data Platform

[![CI](https://github.com/devp1866/wildlife-research-data/actions/workflows/ci.yml/badge.svg)](https://github.com/devp1866/wildlife-research-data/actions/workflows/ci.yml)
[![Security Audit](https://github.com/devp1866/wildlife-research-data/actions/workflows/security.yml/badge.svg)](https://github.com/devp1866/wildlife-research-data/actions/workflows/security.yml)

Monorepo for managing autonomous camera-trap surveys with ML-assisted detection/classification, RBAC + HMAC-SHA256 sensitive-species location privacy, EXIF GPS stripping, append-only hash-chained audit logs, Ed25519-signed export summaries, and TDWG Camtrap DP 1.0 exports.

## Architecture

```mermaid
flowchart LR
  Browser["Next.js Web (^16.4.6)"] -->|"HTTPS + JWT + SSE"| API["Express API Gateway (apps/api)"]
  Browser -->|"Direct Presigned POST (<=50 MB)"| S3["AWS S3 / MinIO"]
  API -->|"service_role + RBAC"| Supa["Supabase (Postgres + PostGIS + Auth)"]
  API -->|"BullMQ + Pub/Sub + Rate Limits"| Redis["Redis >= 6.2"]
  API -->|"Presigned URLs + Cleanup"| S3
  Worker["BullMQ Worker (apps/api/src/worker.ts)"] --> Redis
  Worker --> S3
  Worker --> Supa
  Worker -->|"X-Internal-API-Key (internal network)"| ML["FastAPI ML Service (apps/ml-service)"]
```

## Stack

- **Web (`apps/web`)**: Next.js `^16.4.6` (standalone output), React `19.2.4`, Tailwind CSS v4, ShadCN/Base UI, Leaflet (self-hosted icons), Recharts, `@microsoft/fetch-event-source`.
- **API & Worker (`apps/api`)**: Express, TypeScript, Zod config/validation, `pino`, BullMQ, `ioredis`, `rate-limit-redis`, `sharp`, `exifr`, `luxon`, `suncalc`, `canonicalize` (RFC 8785) + Ed25519, `exceljs`, `archiver`, `prom-client`.
- **ML Service (`apps/ml-service`)**: Python `>= 3.11`, FastAPI, `PytorchWildlife==1.3.0` (MegaDetector V6 `MDV6-yolov10-e`), `speciesnet==5.0.5` (**2,000+ labels** across wildlife species, higher taxa, and non-animal classes per official package documentation).
- **Database / Auth**: Supabase (Postgres 15+ with PostGIS, timestamped migrations in `supabase/migrations/`).

## Key Security & Integrity Features

- **Location Privacy**: HMAC-SHA256 ring obfuscation (default 2–5 km) keyed by `OBFUSCATION_SECRET` (>= 32 bytes, fail-closed in production). Sensitivity is data-driven (`species.is_sensitive` + per-project overrides) and enforced for callers lacking `view_precise_location`.
- **EXIF GPS Stripping**: EXIF metadata is extracted via `exifr` (`reviveValues: false`) into Postgres first, then images are re-encoded with `sharp.rotate()` and verified GPS-free before S3 storage. MP4 stripping uses `ffmpeg` when installed (otherwise flagged honestly as unstripped).
- **Authenticated Live Updates**: `public.sightings` is removed from `supabase_realtime`; updates stream `{type, sightingId, status}` over Redis-backed SSE (`GET /api/projects/:projectId/events`).
- **Signed Data Exports**: Append-only SHA-256 hash-chained `sighting_audit_logs` + Ed25519-signed RFC 8785 canonical JSON export certificates persisted in `provenance_certificates` (`GET /.well-known/cert-public-key`, `POST /api/certificates/verify`). *Integrity-checked, digitally signed data export. Not a regulatory attestation.*
- **Timezone Correctness**: Per-project/per-camera IANA timezones parsed via `luxon` with `suncalc` sunrise/sunset triage, Camtrap DP ISO 8601 offsets, and camera-local diel activity bins.

## One-Command Quickstart

Prerequisites: Node.js `>= 20`, Python `>= 3.11`, Docker, and Supabase CLI.

```bash
cp .env.example .env      # fill in SUPABASE_*, OBFUSCATION_SECRET, ML_SERVICE_API_KEY, etc.
supabase start            # starts local Postgres + Auth (run `npm run db:migrate` to apply migrations)
npm run demo              # generates synthetic sample images, starts docker compose stack, seeds demo user/project
```

To run tests locally:

```bash
npm run typecheck
npm run test:coverage     # API vitest suite (>= 70% security-critical coverage gate)
npm run test --workspace=web
cd apps/ml-service && venv/bin/pytest
```

## Environment Variables

| Variable | Component | Required in Prod | Description |
| :--- | :--- | :--- | :--- |
| `SUPABASE_URL` | API / Worker | Yes | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | API / Worker | Yes | Supabase `service_role` key (server-only) |
| `AWS_REGION` | API / Worker | Yes | S3 region |
| `AWS_S3_BUCKET_NAME` | API / Worker | Yes | Target S3/MinIO bucket |
| `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` | API / Worker | No | Omit on AWS to use IAM role / default chain; set for MinIO |
| `S3_ENDPOINT` / `S3_FORCE_PATH_STYLE` | API / Worker | No | Custom endpoint for MinIO (`http://minio:9000`, `true`) |
| `REDIS_URL` | API / Worker | Yes | Redis `>= 6.2` URL for BullMQ, cache, SSE, and rate limits |
| `ALLOWED_ORIGINS` | API | Yes | Comma-separated CORS allow-list |
| `TRUST_PROXY_HOPS` | API | No (default `1` in prod) | Reverse proxy hops for client IP rate limiting |
| `OBFUSCATION_SECRET` | API / Worker | Yes (`>= 32` bytes) | HMAC-SHA256 secret for coordinate privacy |
| `OBFUSCATION_MIN_RADIUS_M` / `MAX_RADIUS_M` | API / Worker | No (`2000`/`5000`) | Ring radius bounds in meters |
| `CERT_SIGNING_PRIVATE_KEY` | API / Worker | Yes (Ed25519 PEM) | Private key signing export provenance payloads |
| `CERT_SIGNING_KEY_ID` | API / Worker | No | Optional explicit key ID (defaults to SHA-256 prefix of public key) |
| `ML_SERVICE_URL` | API / Worker | Yes | Internal ML URL (e.g. `http://ml-service:8000`) |
| `ML_SERVICE_API_KEY` | API / Worker / ML | Yes | Shared internal auth secret (legacy `API_KEY` deprecated) |
| `RUN_WORKER_IN_API` | API | No (`false`) | Set `true` only to co-locate worker inside API process |
| `ENABLE_LEGACY_MULTIPART_UPLOAD` | API | No (`false`) | Re-enables deprecated multipart `/sightings/upload` |
| `METRICS_TOKEN` | API | No (empty = disabled) | Bearer token guarding `GET /metrics` |
| `API_INTERNAL_URL` | Web | Yes (SSR/Docker) | Internal backend URL for Next.js `/api/*` rewrite proxy |

## Screenshots

`docs/screenshots/` is reserved for captures from a running local Docker/Supabase demo stack. Captures were not generated during headless hardening because Docker and Supabase CLI were not installed in the build environment.

## Documentation

- [Deployment Guide](docs/deployment.md) (includes S3 CORS & IAM configuration)
- [Threat Model](docs/threat-model.md)
- [Data Protection (GDPR + India DPDP)](docs/data-protection.md)
- [Architecture Decisions](docs/DECISIONS.md) & [ADRs](docs/adr/)
- [Third-Party Notices](THIRD_PARTY_NOTICES.md)
- [Security Policy](SECURITY.md) & [Contributing](CONTRIBUTING.md)
- [Hardening Progress](docs/HARDENING_PROGRESS.md) & [Deployment Readiness](DEPLOYMENT_READINESS.md)
- Internal engineering notes live under `docs/internal/`.
