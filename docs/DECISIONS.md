# Architectural & Security Decisions Log

## DEC-001: Git Branching During Hardening
- **Decision:** Execute commits on the current branch (`main`) starting from base commit `a8a3706` instead of creating `hardening/production-ready`.
- **Rationale:** User explicitly instructed `(not now untill I specifically tell you)` for the `hardening/production-ready` branch. Recording base commit `a8a3706` allows cleanly branching later if desired.

## DEC-002: Sensitive Location Redaction Scope & Permission Key
- **Decision:** Use permission key `view_precise_location` (exact key specified in hardening brief) alongside existing dot-namespaced keys in `permission.service.ts`. Default granted to `researcher`, `project_lead`, and `admin`; denied to `viewer` (overridable via `permission_overrides`).
- **Decision:** Mark species sensitive via `species.is_sensitive BOOLEAN NOT NULL DEFAULT false`, backfilled to `true` where `UPPER(conservation_status) IN ('CR', 'EN', 'VU')`, with per-project override support via `projects.sensitive_species_overrides JSONB` (`{ include_species_ids: string[], exclude_species_ids: string[] }`).
- **Decision:** When a sighting has no explicit species row yet, check `species.is_sensitive` and fall back to checking `metadata.classification.species` / `metadata.verified_species` against the sensitive lookup so unclassified sensitive species are not prematurely exposed.
- **Decision:** Redact `camera.location` on `/cameras` and `/map/sightings/:sightingId` for users lacking `view_precise_location` whenever any sighting linked to that camera is sensitive (or coarsen provenance certificate bounding boxes to ~5 km / 0.05° grid cells if sensitive species exist in the project).
- **Decision:** Use HMAC-SHA256 keyed with `OBFUSCATION_SECRET` (min 32 bytes; production startup fails if unset or short). Non-production uses an explicit CSPRNG ephemeral secret generated once per process (with a warning log) rather than a hardcoded constant, ensuring locations are never reversibly derived from a public source constant.
- **Decision:** Ring displacement defaults to `[2000, 5000]` meters (configurable via `OBFUSCATION_MIN_RADIUS_M` / `OBFUSCATION_MAX_RADIUS_M`, bounded safely within 500–25000 m with min <= max). Uses uniform area sampling (`r = sqrt(min^2 + u * (max^2 - min^2))`) and angle `theta = v * 2 * pi` derived from distinct slices of the HMAC-SHA256 digest.

## DEC-003: Image Metadata Sanitization Strategy
- **Decision:** Use `sharp` (already a direct dependency of `apps/api`) with `.rotate()` (auto-orient from EXIF Orientation tag) followed by re-encoding (JPEG quality 95, PNG lossless compression, WebP quality 95) which strips all EXIF/GPS/IPTC/XMP metadata without adding a native binary dependency or fragile custom JPEG marker parser. Verify output buffer with `exifr.parse(buf, { gps: true, tiff: true, xmp: true, iptc: true })` and throw if any GPS/location tag remains.
- **Decision:** For MP4 uploads, if `ffmpeg` is available on `PATH`, run `ffmpeg -i ... -map_metadata -1 -c copy` via safe `execFile` (no shell interpolation); if `ffmpeg` is not installed (as in this host), log a clear warning, set `metadata.media_metadata_stripped = false`, `metadata.media_sanitization_note`, and document the limitation prominently.

## DEC-004: Database Layout & Existing Migrations
- **Decision:** All database schema migrations live exclusively in timestamped `supabase/migrations/` (resolving duplicate `007` ordering). Legacy `apps/api/src/db/migrations/` and `apps/api/src/db/reset_database.sql` were deleted (historical copies remain in git history at commit `a8a3706`).

## DEC-005: Append-Only Audit Logs & GDPR Erasure Compatibility
- **Decision:** Drop foreign keys on both `sighting_audit_logs.sighting_id` and `sighting_audit_logs.user_id`, and omit storing `user_email` in `sighting_audit_logs`.
- **Rationale:** `sighting_audit_logs` uses a strict `BEFORE UPDATE` trigger that raises unconditionally to keep the SHA-256 hash chain append-only. An `ON DELETE SET NULL` FK on `user_id` or a GDPR email-scrubbing `UPDATE` would violate that trigger and break account erasure. Storing only a pseudonymous `user_id` UUID (no raw email, no FK) preserves both GDPR erasure and chain integrity.
- **Note:** Only `public.delete_project_cascade_rpc(uuid)` sets transaction-local `app.allow_audit_purge = 'on'` so audit rows can be purged exclusively during authorized project deletion.

## DEC-006: Next.js Middleware Auth Redirect Deferred
- **Decision:** Keep client-side `AuthGuard` protecting dashboard routes rather than adding an edge/Next middleware cookie redirect.
- **Rationale:** The web client uses `@supabase/supabase-js` storing sessions in `localStorage` rather than HTTP-only cookies via `@supabase/ssr`. Checking cookies in Next middleware without migrating the entire session flow would break sign-in and cause redirect loops. Future improvement: adopt `@supabase/ssr` cookie sessions to enable server-side middleware redirects.

## DEC-007: Legacy Multipart Upload Endpoint & Multer Upgrade
- **Decision:** Migrated `upload-dialog.tsx` to presigned direct-to-S3 POST uploads (`POST /sightings/upload-url` → S3 POST → `POST /sightings/confirm` → `ingest-media` worker). The old multipart `/sightings/upload` endpoint returns `410 Gone` unless `ENABLE_LEGACY_MULTIPART_UPLOAD=true`. Upgraded `multer` from `1.4.5-lts.1` to `2.5.0` for `documents/upload` (not yet migrated to presigned POST).

## DEC-008: Temporary Risk Acceptance — Pillow `CVE-2026-137940`
- **Advisory:** `CVE-2026-137940` (alias `GHSA-rr9w-vmjp-9cg9`; CWE-190 integer overflow in `src/_imagingmath.c` `DIV_I`/`MOD_I` when dividing `INT32_MIN` by `-1` on mode `I` images such as crafted TIFFs; Medium severity DoS crash, CVSS 5.7).
- **Advisory URLs:**
  - https://nvd.nist.gov/vuln/detail/CVE-2026-137940
  - https://github.com/advisories/GHSA-rr9w-vmjp-9cg9
- **Verification (`pip-audit -r apps/ml-service/requirements.txt --format json` on 2026-12-22):** Confirmed `pillow==13.0.0` matches `CVE-2026-137940` with alias `GHSA-rr9w-vmjp-9cg9` and `fix_versions: []` (fix `13.1.0` not yet published on PyPI).
- **Impact Analysis for `apps/ml-service`:**
  - `apps/ml-service` never calls `PIL.ImageMath` (`DIV_I`/`MOD_I`).
  - `inference.py` enforces `ALLOWED_PIL_FORMATS = ("JPEG", "PNG", "WEBP")` (rejecting TIFF) and `Image.MAX_IMAGE_PIXELS = 100_000_000`.
  - Every image is magic-byte-checked and decoded/re-encoded via `sharp` inside `api`/`worker` before reaching `ml-service`.
  - `ml-service` publishes zero host ports and requires `ML_SERVICE_API_KEY`.
- **Decision:** Temporarily accept risk while pinned to `Pillow==13.0.0` (latest available). Do **not** hide the advisory from `pip-audit` raw reporting without referencing this decision. Automated monthly reminder workflow: `.github/workflows/pillow-cve-check.yml`.
- **Review Date:** `2027-01-22` — upgrade to `Pillow>=13.1.0` immediately once published on PyPI.


