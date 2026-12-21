# Threat Model

## Critical Assets

1. **Precise GPS locations of sensitive wildlife species** (`CR`, `EN`, `VU`, plus project-configured overrides).
2. **Camera station metadata and coordinates** (which indirectly reveal habitat locations).
3. **Human images captured incidentally by camera traps** (privacy under GDPR / India DPDP).
4. **Scientific audit history and signed export provenance certificates.**
5. **Internal service credentials** (`SUPABASE_SERVICE_ROLE_KEY`, `OBFUSCATION_SECRET`, `CERT_SIGNING_PRIVATE_KEY`, `ML_SERVICE_API_KEY`).

## Threats & Implemented Mitigations

| Threat | Mitigation | Residual Risk / Follow-up |
| :--- | :--- | :--- |
| Reversible coordinate obfuscation (ID-hash subtraction) | Keyed HMAC-SHA256 (`OBFUSCATION_SECRET`, >= 32 bytes) projecting into a 2–5 km annulus via `location-privacy.service.ts`; production refuses startup without secret. | Key rotation changes fuzzed positions (document planned rotation windows). |
| Bbox oracle binary search on `/map/sightings` | For callers lacking `view_precise_location`, DB query envelope is expanded by max fuzz radius and requested bbox is applied post-redaction. | Rate limiting reduces repeated probing. |
| EXIF GPS leakage in original S3 images | EXIF extracted into DB first; images re-encoded via `sharp.rotate()` and verified GPS-free with `exifr` before storing. | MP4 requires `ffmpeg` installed on worker host; otherwise flagged unstripped. |
| Direct Supabase Realtime bypass of RBAC/redaction | `public.sightings` removed from `supabase_realtime` (`REPLICA IDENTITY DEFAULT`); live updates stream only `{type, sightingId, status}` via authenticated API SSE over Redis pub/sub. | Operator must verify no manual Realtime/RLS policies were added in Supabase Dashboard. |
| Cross-tenant IDOR across projects | `requireMembership()`/`requirePermission()` verify `project_members` on every route; `assertResourceInProject()` scopes IDs; `/sightings/confirm` validates `projects/{projectId}/staging/` prefix. | Continue adding IDOR regression tests for new endpoints. |
| Audit trail tampering or cascade loss | Append-only SHA-256 hash-chained `sighting_audit_logs` with `pg_advisory_xact_lock`, UPDATE/DELETE triggers, dropped sighting/user FKs, and Ed25519 + RFC 8785 signed exports (`provenance_certificates`). | Live Postgres superuser can still disable triggers; mitigate via least-privilege DB roles & off-site log backups. |
| Unauthenticated internal ML service | `ML_SERVICE_API_KEY` required fail-closed when `ENV=production`; `ml-service` bound on Docker internal network only (no published host port). | Rotate `ML_SERVICE_API_KEY` periodically. |
| Spoofed file uploads / CSV & Excel formula injection | Presigned POST enforces <= 50 MB + exact MIME; `ingest-media` worker validates magic bytes and deletes rejected staged objects; `escapeCsvCell` / `sanitizeSpreadsheetCell` neutralize formulas. | Malware scanning (e.g., ClamAV) not currently integrated for PDFs/Office docs. |
