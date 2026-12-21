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
