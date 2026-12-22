# Deployment Guide

## Architecture Overview

- **Database & Auth:** Managed Supabase (Postgres 15+ with PostGIS + Auth) or local `supabase start`.
- **Object Storage:** AWS S3 (production, IAM role / default credential chain) or MinIO (local/self-hosted).
- **Queue / Cache / PubSub / Rate Limiting:** Redis >= 6.2 (required for BullMQ).
- **Compute:** `web` (Next.js standalone), `api` (Express Gateway), `worker` (BullMQ standalone), `ml-service` (FastAPI + PyTorch CPU, internal network only).

## Required S3 Bucket Configuration

1. **Block all Public Access** (ON for all 4 S3 public-access settings).
2. **Lifecycle Rule:** Expire objects with prefix `projects/*/staging/` after **1 day** so aborted direct-to-S3 uploads do not accumulate.
3. **CORS Policy (required for direct-to-S3 presigned POST uploads from browser):**

```json
[
  {
    "AllowedHeaders": ["*"],
    "AllowedMethods": ["GET", "POST", "PUT", "HEAD"],
    "AllowedOrigins": ["https://app.your-domain.example"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

*(For local development with MinIO or dev API, set `AllowedOrigins` to `["http://localhost:3000"]`.)*

### Local MinIO CORS & Public Endpoint Setup

- Server-side S3 calls inside Docker Compose use `S3_ENDPOINT=http://minio:9000`.
- Browser direct presigned POST uploads cannot resolve `minio:9000`, so the API uses `S3_PUBLIC_ENDPOINT=http://localhost:9000` (default) **exclusively** for presigned POST URLs returned to clients. Leave `S3_ENDPOINT` empty in AWS production so standard virtual-hosted AWS endpoints are used.
- `docker-compose.yml` sets `MINIO_API_CORS_ALLOW_ORIGIN=${ALLOWED_ORIGINS:-http://localhost:3000}` on the `minio` service so browser POST uploads succeed immediately. For a standalone MinIO instance, start it with `MINIO_API_CORS_ALLOW_ORIGIN="http://localhost:3000"` (or comma-separated origins).

### Running Locally With `supabase start` + `docker compose up --build`

1. Start local Supabase first:
   ```bash
   supabase start
   supabase db reset
   ```
   Copy the printed `anon key` and `service_role key` into `.env`.
2. In `.env`, keep server-side URLs pointing to the host and browser URLs pointing to `localhost`:
   ```env
   SUPABASE_URL=http://host.docker.internal:54321
   NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321
   NEXT_PUBLIC_API_URL=http://localhost:3001/api
   S3_ENDPOINT=http://minio:9000
   S3_PUBLIC_ENDPOINT=http://localhost:9000
   ```
   `docker-compose.yml` configures `extra_hosts: ["host.docker.internal:host-gateway"]` on both `api` and `worker` so this works on Linux as well as Docker Desktop.
3. Start the full stack:
   ```bash
   docker compose up --build --wait
   ```

### ML Service Egress & Model Weights Strategy

- `ml-service` publishes **no host ports** and is never exposed via the reverse proxy.
- In `docker-compose.yml`, `ml-service` attaches to the `frontend` network solely for outbound HTTPS egress to download MegaDetector V6 and SpeciesNet weights on first use into the persistent named volume `ml_weights` (`/home/mluser/.cache`), keeping container images small and CI builds fast.
- For air-gapped production deployments without egress, build `ml-service` with `--build-arg BAKE_WEIGHTS=1` (`docker build --build-arg BAKE_WEIGHTS=1 ./apps/ml-service`), which pre-downloads MegaDetector V6 and SpeciesNet weights into `/home/mluser/.cache`, and remove `ml-service` from the `frontend` network so it runs purely on `internal: true`.

4. **IAM Role Policy (least privilege — no static keys in AWS production):**
   Grant `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject`, `s3:ListBucket` scoped exclusively to your bucket ARN and `arn:aws:s3:::<bucket>/*`.

## Production Secret Generation

Generate fresh unique secrets (never reuse across environments):

```bash
# OBFUSCATION_SECRET & ML_SERVICE_API_KEY & METRICS_TOKEN
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# CERT_SIGNING_PRIVATE_KEY (Ed25519 PKCS#8 PEM, JSON-escaped for single-line .env)
node -e "const {generateKeyPairSync}=require('crypto');const k=generateKeyPairSync('ed25519');console.log(JSON.stringify(k.privateKey.export({type:'pkcs8',format:'pem'})))"
```

### Cold-Start Species Sensitivity (`SENSITIVE_WHEN_STATUS_UNKNOWN`)

- Keep `SENSITIVE_WHEN_STATUS_UNKNOWN=true` (the default) in production so any newly created species whose IUCN status is `NULL`, `DD`, or `NE` (e.g., after a cold start or temporary GBIF outage) fails closed and redacts coordinates for viewers without persisting `is_sensitive = true`. Once enrichment updates the species to `LC`/`NT`, normal visibility resumes automatically.
- Curated poaching-targeted genera in `public.sensitive_taxa` (mirrored in `SENSITIVE_GENERA` in `location-privacy.service.ts`) are always flagged `is_sensitive = true` regardless of status. See [data-protection.md](./data-protection.md) for the full list.

## Reverse Proxy & TLS

- Terminate TLS at Nginx / Caddy / Load Balancer in front of `web` (`:3000`) and `api` (`:3001`).
- Set `TRUST_PROXY_HOPS` accurately (typically `1` behind a single Nginx proxy).
- Disable proxy buffering on SSE route `/api/projects/*/events` (`proxy_buffering off;`). Express also sends `X-Accel-Buffering: no`.
- **Never expose** `ml-service` (`:8000`), `redis` (`:6379`), or `minio` console (`:9001`) publicly.

## Database Migrations

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Verify in the Supabase Dashboard after migrating:
- Zero public policies exist on any `public.*` table (RLS enabled on all tables).
- `public.sightings` is **NOT** in the `supabase_realtime` publication.
