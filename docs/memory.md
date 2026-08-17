# memory.md

### Project Snapshot
Phase 8 (Production Hardening & UI/UX Polish) is now complete. The web platform is feature-complete for the current scope.

## Completed Work Log
- Built `/login` and `/register` pages in Next.js using ShadCN UI components.
- Auth middleware (JWT), RBAC middleware (project-scoped roles), error middleware (centralized).
- Core schema migrations 001–005: organizations, users, projects, cameras, folders, tags, sightings, documents.
- Phase 2: folder tree, sighting grid, tags in `explorer/page.tsx`.
- Phase 3: S3 upload pipeline (`storage.service.ts`), `UploadDialog` with per-file XHR progress, ML queue via BullMQ.
- Phase 4: MegaDetector V6 → classifier pipeline, Review queue UI, Phase 4.9 Document Management + Excel export.
- Phase 5: Map & GIS — PostGIS integration, GeoJSON export, clustering.
- Phase 6: Camera Management — full CRUD, server-side validation, Map and Upload integration.
- Phase 7 & 7.5: User Roles & Fine-Grained Permissions (RBAC, overrides).
- **Phase 8 (Production Hardening & UI/UX Polish — complete):**
  - Migration `009_phase8_invite_rejected.sql`: added `rejected` to status enum in invitations.
  - Invite Flow Correction: Enforced explicit accept/reject. The backend no longer auto-adds existing users. `POST /api/invitations/:inviteId/accept` and `reject` implemented. Pending invites fetchable for in-app inbox.
  - Accept/Reject Screen: Built `app/invitations/accept/page.tsx` for magic-link auth redirects.
  - Sidebar Invite Badge: Integrated pending invitations into `ProjectContext.tsx` and displayed a notification bell in `sidebar.tsx`.
  - Document Tabular Viewer: Built client-side `document-table-viewer.tsx` utilizing `papaparse` (CSV) and `xlsx` (Excel), avoiding Microsoft Office Online iframes. Allowed `text/csv` uploads.
  - React Error Boundaries & Custom Error Pages: Added `components/error-boundary.tsx` wrapping the dashboard. Added `not-found.tsx` (404) and `error.tsx` (500).
  - Env Validation: Added startup scripts in `server.ts` (API) and `main.py` (ML service) to prevent silent failures on missing config.
  - Security Hardening: Installed and configured `helmet` and `express-rate-limit` (General, Auth, Upload limits) in `server.ts`. Locked CORS.
  - Real Content Pages: Updated `about-us`, `support`. Created `privacy` and `terms` pages with actual content and linked them in the footer.
  - 2FA Integration: Implemented TOTP setup in `app/(dashboard)/settings/security/page.tsx` and `verify-mfa` page during login flow using Supabase MFA APIs.

## Current Phase & Status
**Phase 8 Complete**
- **Status:** All Phase 8 tasks finished and verified via TypeScript check.
- **Completed:** Phase 8. The application is now ready for staging/production deployment.

## Key Decisions Log
- **Invite Logic:** An explicit "Accept" is required to create a `project_members` record to prevent silent auto-adds and spam.
- **Tabular Viewer:** Client-side parsing using `papaparse`/`xlsx` was chosen for better UX instead of a third-party iframe (which required public URLs).
- **Security & 2FA:** Supabase's native AAL (Authenticator Assurance Level) and MFA APIs were used to ensure seamless integration with the existing auth stack.
- **Env Validation:** Fail-fast strategy on startup for critical environment variables prevents runtime surprises.

## Known Issues
- `001_core_schema.sql` through `009_phase8_invite_rejected.sql` must all be run manually in Supabase SQL Editor for a fresh deploy.
- UploadDialog uses sequential XHR uploads for accurate per-file progress tracking.

## Next Steps
- **Deployment:** Proceed with the final staging deployment, regression testing on a live server, and production rollout.
