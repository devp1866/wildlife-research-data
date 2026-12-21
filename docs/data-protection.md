# Data Protection (GDPR & India DPDP Act)

This document describes how `wildlife-research-data` handles personal data and incidental human captures in alignment with GDPR and India's Digital Personal Data Protection (DPDP) Act principles.

## Categories of Personal Data

- **Researcher accounts:** email, full name, user ID (stored in Supabase Auth + `public.users`).
- **Collaboration records:** project memberships, invitations, comments, activity log entries.
- **Incidental human captures:** camera traps occasionally photograph rangers, villagers, or vehicles. MegaDetector flags these under `metadata.human_activity` with timezone-accurate `suncalc` day/night triage (`routine_staff` vs `unverified`).

## Data Minimization & Privacy Controls

- **GPS metadata removal:** Uploaded images are stripped of EXIF/GPS/XMP/IPTC tags before S3 persistence (`media-sanitizer.service.ts`).
- **Location access control:** Precise coordinates of sensitive species (`CR`, `EN`, `VU`, and project overrides) require permission `view_precise_location`.
- **Presence channel:** Broadcasts only `user_id` and `full_name` (email intentionally omitted).
- **Append-only audit logs:** `sighting_audit_logs` stores a pseudonymous `user_id` UUID and intentionally omits raw email addresses (`user_email` is always stored as `NULL`).

## Retention & Human-Image Handling

- Projects configure `empty_frame_policy` (`keep` or `discard`).
- **Operational policy (owner-enforced):** Human/vehicle detections flagged under `human_activity` should be reviewed promptly via `/review` triage (`routine_staff`, `flagged`, or `dismissed`). Non-evidentiary human images containing identifiable individuals should be deleted unless a lawful basis requires retention.
- **Media hashes & backups:** Automated backup retention should be aligned with organizational data retention schedules (recommended: 30–90 days for DB point-in-time recovery, S3 lifecycle expiration for abandoned `staging/` uploads after 24 hours).

## Data Subject Rights (DSR)

- **Access & Portability:** `GET /api/users/me/export` returns the caller's profile, memberships, invitations, comments, activity log entries, and audit references as JSON.
- **Erasure:** `DELETE /api/users/me` (requiring `{ "confirm": "DELETE" }`) purges solo-owned projects (S3 + `delete_project_cascade_rpc`), clears mutable PII references, blocks erasure only if the user is the sole admin of a shared project (`LAST_ADMIN`), and deletes the Supabase Auth user. Because `sighting_audit_logs` is strictly append-only and stores no email and no FK to `users`, account erasure completes without mutating the audit hash chain.
