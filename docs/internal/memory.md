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
**Security Hardening & Legal Compliance Complete**
- Added `apps/api/src/utils/security.ts` (UUID validation, email normalization, finite coordinate bounds, magic-byte file verification, CSV/spreadsheet formula neutralization, HTML escaping, Content-Disposition hardening, role hierarchy checks).
- Fixed cross-project IDOR vulnerabilities in `documents.controller.ts`, `sightings.controller.ts`, `comments.controller.ts`, `cameras.controller.ts`, `tags.controller.ts`, `folders.controller.ts`, and `projects.controller.ts`.
- Enforced consistent IUCN CR/EN coordinate protection for `viewer` role across `getNeedsReviewSightings`, `getMapSightingDetail`, `exportMapGeoJSON`, and all `exportSightings` formats (`dwc`, `geojson`, `kml`, `xlsx`, `camtrap-dp`).
- Tightened `auth.middleware.ts` JWT cache TTL against `exp`, `rbac.middleware.ts` UUID validation, `members.controller.ts` & `invites.controller.ts` privilege escalation checks + audit logging, `permissions.controller.ts` pre-mutation lockout guardrail & read scoping, and `taxonomy.service.ts` PostgREST filter sanitization.
- Added GDPR / India DPDP Data Subject Rights (`GET /api/users/me/export`, `DELETE /api/users/me`) + Profile Settings UI, and updated `/privacy` and `/terms`.
- Added migration `015_security_rls_hardening.sql` enabling RLS on `camera_maintenance_logs` and `sighting_audit_logs` and setting `ON DELETE SET NULL` on `sightings.verified_by`.
- Added `Content-Security-Policy` in `apps/web/next.config.ts`, Open Redirect guard (`safeRedirectPath`) in login & MFA flows, localStorage cleanup on logout, and ML service hardening (50 MB cap, optional `X-Internal-API-Key`, restricted Pillow formats + pixel limit).
- Upgraded vulnerable npm dependencies (`cross-spawn` in `apps/web` -> 0 vulnerabilities; `zod@^4.6.7` in `apps/api` -> 0 critical/high vulnerabilities) and added `.github/workflows/security.yml` (Gitleaks, Semgrep, npm audit, Trivy).
- **Home/Dashboard Shell Unification & Boot Latency Optimization:**
  - Converted `/` (`apps/web/app/page.tsx`) to a React Server Component with `HomeIcons` client boundary (`components/home-icons.tsx`) and adaptive signed-in workspace navigation (`components/auth-navigation.tsx`).
  - Replaced duplicate `ProjectProvider`+`Sidebar` wrapping on info/legal/support pages with a unified adaptive header (`components/conditional-dashboard-wrapper.tsx`), relocated `/support` out of `(dashboard)` to `app/support/page.tsx`, and synced `robots.ts`, `public/robots.txt`, and `sitemap.ts`.
  - Consolidated Supabase auth session lookups (`lib/supabase-client.ts` `getSyncSession` / `getCachedSession`), removed redundant boot waterfalls & RLS-blocked client queries in `ProjectContext.tsx`, added synchronous session fast-path in `AuthGuard`, upgraded `/dashboard` to cache-first via `query-cache.ts`, and ensured `LogoutButton` clears query cache & `wildlife_*` storage keys.
- **Database Hardening, Clean Reset & S3 Orphan Prevention:**
  - Moved PostGIS setup into the `extensions` schema in `002_core_crud.sql`, hardened `delete_folder_cascade_rpc` (`SET search_path = public, pg_temp`, `service_role`-only `EXECUTE`) in `007_phase7_concurrency.sql`, and made enums/indexes idempotent across `001`–`012` (all migrations now live exclusively in `supabase/migrations/`; legacy `apps/api/src/db/reset_database.sql` and `fresh_setup.sql` were removed).
  - Updated `folders.controller.ts` (`deleteFolder`) to batch-delete both original S3 objects and thumbnails cleanly after cascade delete, and updated `storage.service.ts` to invalidate `s3:presigned:*:inline` Redis cache entries on deletion.
- **App-Wide UI/UX Polish & Accessibility Pass (`apps/web`, 46 files):**
  - Audited via `ui-ux-designer` subagent and aligned with `docs/Design.md` + WCAG 2.2 AA: added accessible `--accent-amber-on-dark` (`#F0B44C`, 7.39:1 on `#173321`), `--accent-amber-text` (`#8F5907`, 5.83:1 on white), `.bg-topo-pattern` / `.bg-topo-pattern-dark` inline SVG utilities, global `:focus-visible` outlines, and `prefers-reduced-motion` rules; tightened component radii (`button`, `card`, `badge`, `dialog`, `alert-dialog`, `select`, `input`).
  - Rebuilt responsive app shell: mobile top bar + slide-over drawer in `sidebar.tsx` (persisted desktop collapse via `localStorage` + `useSyncExternalStore`, skip-to-content link, removed nested `<Link><Button>`), horizontal mobile tab strip in `settings/layout.tsx`, mobile folder drawers in `explorer/page.tsx` and `documents/page.tsx`, vertical mobile layout in `sighting-detail-modal.tsx`, and wrapping toolbars across `analytics`, `reports`, `cameras`, `map`, and `review`.
  - Fixed real UX bugs: `upload-dialog.tsx` object-URL revocation bug (was revoking earlier previews when adding files), `explorer/page.tsx` `setInterval` churn (now depends on `hasActiveJobs` boolean instead of `sightings`), removed `scroll-smooth` from virtualized grid, replaced all 8 browser `alert()`/`confirm()` calls with `AlertDialog` or `toast.error()`, switched `analytics/page.tsx` Recharts from hardcoded dark hexes to light `Design.md` tokens, fixed `2,000+` vs `10,000` copy contradiction on `/`, removed emojis used as UI icons, and added `LogoutButton` loading/error handling plus `PresenceIndicator` timer cleanup & privacy fallback.
  - Verified: `tsc --noEmit`, `eslint` (0 warnings), `vitest run` (2/2 passed), and `next build` (29/29 routes prerendered).

## Known Issues
- For a clean local Supabase setup/reset, run `supabase start && supabase db reset` using `supabase/migrations/` (the single source of truth).
- UploadDialog uses sequential XHR uploads for accurate per-file progress tracking.

## Next Steps
- **Deployment:** Proceed with the final staging deployment, regression testing on a live server, and production rollout.
