# phases.md
## Wildlife Research Data Management Platform — Production Phases

> **Purpose:** Work happens in these phases, in order. Each phase has a checklist that must be fully checked before moving to the next phase. An AI agent picking up this project should first check `memory.md` to see which phase is currently active, then work only within that phase's scope unless told otherwise.

**Rule for AI agents:** Before marking any checklist item complete, verify it actually works (don't assume). After completing a phase, update `memory.md` with what was done, then state clearly: "Phase X complete, ready for Phase X+1" — don't auto-continue into the next phase without that checkpoint unless explicitly instructed to keep going.

---

## Phase 0 — Project Scaffolding & Setup
**Goal:** Repo exists, all three apps boot, environments are wired.

- [ ] Monorepo structure created matching `Architecture.md` §5
- [ ] Next.js app boots (`apps/web`), Tailwind + ShadCN installed and configured
- [ ] Express app boots (`apps/api`) with a working health-check route
- [ ] FastAPI app boots (`apps/ml-service`) with a working health-check route
- [ ] Supabase project created (Postgres + Auth); connection verified from `apps/api`
- [ ] AWS S3 bucket created; scoped IAM user created (not root credentials); connection verified from `apps/api`
- [ ] Redis instance running; BullMQ connects successfully
- [ ] `.env.example` created and documented for all three apps
- [ ] Base README with local dev setup instructions
- [ ] `memory.md` initialized

---

## Phase 1 — Auth & Core Schema
**Goal:** Users can sign up/log in, RBAC exists, foundational tables are migrated.

- [ ] Supabase Auth wired into frontend (login/register pages)
- [ ] JWT verification middleware working in Express
- [ ] Core tables migrated: `organizations`, `users`, `projects`, `project_members`
- [ ] RBAC middleware enforces project-scoped roles (per `rules.md` §4)
- [ ] Manual test: user A cannot access user B's project data via API, even by guessing IDs
- [ ] `memory.md` updated with schema decisions made

---

## Phase 2 — Core CRUD + Folder/Tag System
**Goal:** The CRM-style data management system works end-to-end (no ML yet).

- [ ] `species`, `sightings`, `cameras` tables migrated
- [ ] `folders` table (self-referencing) + CRUD API
- [ ] `tags` + `sighting_tags` tables + CRUD API
- [ ] Frontend Explorer view: folder tree (recursive render) + tag filter, working together
- [ ] Sort/filter works (by date, species, folder, tag combination)
- [ ] Manual sighting entry (non-image field observation) works end-to-end
- [ ] `memory.md` updated

---

## Phase 3 — Upload Pipeline & Storage
**Goal:** Users can upload camera trap images/videos; files land in storage and are linked to sightings.

- [ ] `storage.service.ts` abstraction built around native AWS S3 (per `rules.md` §7 — no direct AWS SDK calls elsewhere)
- [ ] Project-level `empty_frame_policy` setting (`keep`/`discard`) exists and is editable, defaulting to `keep`
- [ ] Upload UI supports batch upload with progress indication, and lets the user override the empty-frame policy for that batch if desired
- [ ] Uploaded files create `sightings` rows with `status = 'unprocessed'`
- [ ] File validation server-side (type, size) before accepting
- [ ] Uploaded images viewable/downloadable from the Explorer view (served via S3, e.g. presigned URLs)
- [ ] `memory.md` updated

---

## Phase 4 — ML Service Integration
**Goal:** MegaDetector + classifier pipeline works asynchronously via the queue.

- [ ] MegaDetector integrated in `apps/ml-service`, `/detect` endpoint working
- [ ] Fine-tuned classifier integrated, `/classify` endpoint working
- [ ] BullMQ job created on upload; worker calls Node → FastAPI pipeline (per `Architecture.md` §3.1)
- [ ] `status` field transitions correctly: `unprocessed → processing → empty | needs_review | auto_tagged | ml_failed`
- [ ] Empty-frame handling respects project/batch policy: `keep` (default) leaves the sighting as `status = 'empty'`, visible and exportable; `discard` removes both the S3 object and the `sightings` row
- [ ] ML failure does not lose or block the sighting record (per `rules.md` §3)
- [ ] Human verification flow: "Needs Review" queue in UI, confirm/correct action updates `status = 'verified'`
- [ ] Manual test with known sample images (empty frame under both `keep` and `discard` policies, clear animal, ambiguous) — confidence scores and empty-frame behavior both verified
- [ ] `memory.md` updated with model versions used and any accuracy notes

---

## Phase 4.5 — ML Performance & Explorer Functional Rebuild (unplanned, done ahead of schedule)
**Goal:** Improve ML throughput and rebuild Explorer interactions that Phase 2's first pass didn't get right.

- [x] ML job concurrency increased 2 → 5 parallel workers
- [x] Lazy image loading via IntersectionObserver
- [x] On-demand presigned URLs (`GET /sightings/:id/media-url`) instead of bulk-generating URLs upfront
- [x] Skeleton loading states on sighting cards
- [x] Folder tree rebuilt (collapsible, `FolderNode` component, hydration errors fixed)
- [x] Drag & drop between folders (`dataTransfer` API, visual drop-zone highlight)
- [x] Selection toolbar: move/copy/delete
- [x] Cascade delete (folder → sub-folders → sightings → S3 files) with caution dialog
- [x] Sighting Detail Modal overhaul (tabbed: AI / Notes / Tags)
- [x] Review page rebuilt (confidence bars, top-5 predictions, sticky header)

**Note:** logged retroactively — this work happened alongside Phase 4 rather than after it. See `memory.md` Key Decisions Log for the reasoning (ML concurrency change, presigned-URL-on-demand pattern).

---

## Phase 4.7 — Functional Completion, Bug Fixes & UX Refinement (unplanned)
**Goal:** Round out missing CRUD/settings surfaces, fix regressions introduced in 4.5, and polish scroll/interaction quality. Bug fixes take priority over new surfaces within this phase.

**Bug fixes**
- [ ] Sighting copy fixed — creates a genuinely new sighting row + duplicated S3 object; original untouched
- [ ] Sighting move fixed — updates `folder_id` only, no duplication
- [ ] Status pill overlap/detachment on fast scroll fixed at the root cause (virtualized row sizing/positioning), not CSS-patched
- [ ] Smooth scrolling implemented on Explorer grid/list and Review page without conflicting with `react-virtual`'s scroll handling

**New functional surfaces**
- [ ] Sorting/filtering extended to any page still missing it (Review page, Dashboard), using the same backend query-param pattern as Explorer — no second client-side-only sort mechanism
- [ ] Folder-wise sighting counts shown in the folder tree, computed via a real query (not a count of already-loaded/virtualized data)
- [ ] Project Details/Settings view: edit project name, region, `empty_frame_policy`; manage `project_members` and roles (RBAC-respecting); archive/delete project with caution dialog
- [ ] Settings page: personal profile management (name, avatar if applicable, password change via Supabase Auth)
- [ ] About page (static, sourced from `PRD.md` §2 Vision — no invented claims)
- [ ] Support page (mailto link or simple contact form — no ticketing system)
- [ ] Re-verification/correction allowed on ANY sighting status, including already-`verified` — `verified_by`/`verified_at` update on correction, and a decision on whether prior species value is retained in `metadata` is made and documented in `memory.md`

**Analytics dashboard** *(moved forward from Phase 5)*
- [ ] Analytics dashboard: species counts, sightings over time, per-project summary (Recharts)
- [ ] Unverified AI tags are visually distinguished from verified data in charts (per `rules.md` §4)

**UX refinement**
- [ ] Clarity pass: tooltips/labels/micro-copy added where icon-only actions or status meanings are unclear, per `Design.md` §6 voice guidance — no new colors/fonts introduced, no full redesign (that remains scoped to the `frontend-ui-ux-pass` branch)

**Note:** Explorer, the Sighting Detail Modal, and the Review page have now been substantially rebuilt across Phase 2, Phase 4.5, and Phase 4.7. Any collaborator picking up frontend styling work should check the current state of these views before starting, not an earlier version.

---

## Phase 4.9 — Document Management, UI/UX Overhaul & Sightings Export (unplanned, mediator phase)

**Goal:** Add general document storage (PDF/Excel/Word) as its own clean subsystem, give the app its production-grade visual identity before it's ever demoed publicly, and ship a robust sightings-to-Excel export. This is a deliberate "mediator phase" — sits between functional completion and Phase 4.95's deployment, and before Phase 5's geo/map work.

**A. Document Management (new subsystem, additive — does not touch `sightings`)**
- [ ] `documents` table: project_id, folder_id (nullable, reuses the existing `folders` table), s3_object_key, filename, file_type, file_size, uploaded_by, uploaded_at
- [ ] `document_tags` join table (document_id, tag_id) — reuses the existing `tags` table, mirrors the `sighting_tags` pattern
- [ ] Full CRUD API for documents: upload (PDF/XLSX/XLS/DOCX/DOC only, validated server-side by MIME type, not just extension), rename, move between folders, delete, download (short-lived presigned URL, generated on click)
- [ ] New **Documents tab** — a separate top-level nav item and route, NOT merged into Explorer. Has its own folder tree view (reusing the `FolderNode` component/pattern, bound to documents instead of sightings) so images and documents never clutter the same list
- [ ] Sort/filter within Documents tab (file type, upload date, tag) — same backend query-param pattern as Explorer, not a new client-side-only mechanism

**B. Sightings → Excel Export (production-grade, also serves as Phase 5's CSV/export requirement — do not build export twice)**
- [ ] Export endpoint generates an `.xlsx` file with columns: Sr No, Image Name, Image Link, Detection Result (species / needs_review / empty / etc.), Confidence Score, Timestamp, Folder Path, Tags, Uploaded By
- [ ] **Image Link points back into the app** (e.g. `/projects/:id/sightings/:sightingId`), which generates a fresh presigned URL on click — never embed a raw presigned S3 URL directly in the spreadsheet, since those expire and the link would go dead
- [ ] Export respects whatever folder/filter/date-range scope the user has active in Explorer when they trigger it (export "this view," not always the entire project)
- [ ] Uses a streaming Excel writer (not building the whole workbook in memory) so this doesn't choke on large projects
- [ ] Two delivery options from the same generation logic: (a) direct file download, (b) "Save to Documents" — writes the generated file through `storage.service.ts` and creates a `documents` row, so it shows up in the new Documents tab
- [ ] Empty result set (no sightings match the current filter) still produces a valid file with headers, not an error or a crash
- [ ] Error handling follows the standard centralized pattern (`rules.md` §3) — a failed export shows a real error message, never a silent failure or a corrupted download

**C. UI/UX Overhaul (full scope — no collaborator branch conflict, confirmed)**
- [ ] Sidebar redesigned (navigation structure, visual style, and behavior) per the updated direction in `Design.md`
- [ ] Photo-rich landing/dashboard — real imagery, not a text-heavy summary screen
- [ ] Nature-green theme applied consistently and richly across the whole app, per `Design.md`
- [ ] New Documents tab and the export UI both styled to the same standard as the rest of the overhaul, not left as an afterthought
- [ ] **Do not touch** the image virtualization/lazy-loading/rendering-performance code from Phase 4.5 — that's explicitly solved and out of scope for this phase. If a UI change requires touching a file in that path, stop and flag it rather than modifying rendering logic incidentally

**D. Final check for this phase**
- [ ] Every checklist item above verified working, not assumed
- [ ] Full regression pass: login, projects, Explorer (folders/tags/sort/filter), upload, ML detect/classify, review/verify, dashboard, analytics page, new Documents tab, new export feature — nothing that worked before this phase is broken by it
- [ ] `memory.md` updated

---

## Phase 4.95 — Presentation 1 Deployment (Interim, Reduced Scope)

**Goal:** Get whatever is functionally complete through Phase 4.8 actually deployed and demoable on the Oracle Cloud VM, in time for the first presentation — *without* waiting for Map/Export or Collaboration & Polish to be finished first.

**Assumption made here (flag if wrong):** both Phase 5 (Map & Export) and Phase 6 (Collaboration & Polish) are being deferred until after Presentation 1, not just the map/GPS piece — since neither is required to demo what's already built (auth, projects, Explorer, upload, ML detection/classification, review/verification, dashboard, analytics page from 4.8). If Phase 6's collaboration features are actually needed for Presentation 1, say so and this phase's scope should include them.

- [ ] Deploy exactly per `Architecture.md` §6 — Oracle Ampere A1 VM, Docker Compose (web/api/ml-service/redis), Nginx reverse proxy, ML service NOT publicly routed, Let's Encrypt TLS
- [ ] ARM64 compatibility confirmed for `apps/ml-service/requirements.txt` per `rules.md` §1 (do this before spending time on anything else in this phase — it's the one thing that can quietly block everything)
- [ ] Any UI element that references unbuilt Phase 5/6 features (e.g. a "Map" nav link, a "GeoJSON export" button) is either hidden/disabled with a clear "coming soon" state, or removed for now — do not ship a visibly broken link or a button that silently does nothing during a live demo
- [ ] End-to-end smoke test on the deployed VM covering everything through Phase 4.8: login → create project → upload → detection/classification → review/verify → dashboard → analytics page
- [ ] Seed the deployed instance with a small set of realistic demo data — using real camera trap images (no live field hardware deployed for this project), registered against 2-3 clearly-flagged `is_demo` cameras (see `Architecture.md` §4) so sightings resolve real locations through the standard camera-linked pathway, not a bypass. Across at least 2-3 species, including at least one needs-review case, so the presentation isn't demoing an empty app
- [ ] Basic load check under demo-realistic conditions (a few concurrent users clicking around during upload) — per `Architecture.md` §6.3's noted tradeoff, worth actually checking once, not assuming
- [ ] `memory.md` updated: log that this is an *interim* deployment (Phase 5/6 intentionally excluded), note the exact commit/branch deployed, and note what's explicitly out of scope for Presentation 1 so a future session doesn't assume more was done than actually was

**This is not the final deployment.** Phase 7 ("Testing, Deployment & Documentation") still happens later, after Phase 5 and Phase 6 are complete, and will redeploy the fuller feature set for the final presentation. Don't skip Phase 7's checklist later just because this phase already stood up the infrastructure once — re-verify everything on redeploy, since new features (map, exports, collaboration) bring their own risk of breaking something that worked here.

---

## Phase 5 — Map & GIS (resumed, design finalized)
**Goal:** Performant, accurate map view of sightings with viewport-scoped queries, client-side clustering, live-feeling updates via Realtime-triggered refetch, and GeoJSON export. Full design discussion and decisions logged in `Architecture.md` §3.6 — read that before starting.

**Schema**
- [ ] Migration: `sightings.location_source` enum (`camera` | `manual`)
- [ ] Migration: **GIST index** added on `sightings.location` and `cameras.location` — this is not optional, bbox queries degrade badly without it
- [ ] Location resolution rule implemented at write-time: manual override if provided, else inherit camera's `location`

**API**
- [ ] `GET /projects/:id/map/sightings?bbox=&folder=&tag=&species=&status=&dateFrom=&dateTo=` — PostGIS bounding-box query, returns lightweight fields only (id, lat/lng, species, status, thumbnail key), never the whole project at once
- [ ] `GET /projects/:id/map/sightings/:id` — full detail, fetched only on popup open
- [ ] GeoJSON export endpoint reuses the same bbox/filter query convention as the Phase 4.9 Excel export

**Frontend**
- [ ] New "Map" nav entry added to the sidebar (per `Design.md` §8, previously reserved for this)
- [ ] Leaflet + OpenStreetMap tiles rendering, markers color-coded by status using the existing palette (no new colors introduced)
- [ ] Client-side clustering via Supercluster on the bbox-limited point set
- [ ] Marker popup on click: thumbnail + species + confidence + timestamp + link to full sighting detail
- [ ] Same folder/tag/species/date filter bar as Explorer, bound to the same query-param convention
- [ ] "N sightings have no location set" indicator — never silently drop unlocated sightings from view
- [ ] Manual location override UI: click-on-map-to-set-point when creating/editing a sighting without a camera, plus a clear "use camera location" default
- [ ] Supabase Realtime subscription (scoped to the active project) triggers a viewport refetch on relevant sighting changes — implemented as a refetch, NOT fine-grained client-side marker/cluster patching, per the reliability-over-cleverness decision in `Architecture.md` §3.6
- [ ] *(Optional, time-permitting only)* Heatmap density toggle as a secondary view mode

**Explicitly out of scope this phase** — do not build: continuous GPS telemetry ingestion (no data source exists); sensitive-species coordinate fuzzing (logged in `PRD.md` §6 as a future enhancement)

**Verification**
- [ ] Load-test with a project containing a large number of sightings concentrated in a small area — confirm clustering keeps the map responsive, not just correct
- [ ] Confirm a sighting with no camera and no manual override correctly appears in the "no location" count, not silently missing
- [ ] Confirm panning/zooming triggers new bbox queries and doesn't refetch the whole project each time
- [ ] Confirm a Realtime-triggered refetch doesn't cause visible flicker/jank on the map
- [ ] `memory.md` updated

---

## Phase 6 — Analytics Redesign & Map/Sightings UX Fixes
**Goal:** Analytics page becomes a fine-grained, project-connected dashboard reflecting every feature built so far; the map cluster interaction bug is fixed at its root cause.

**Map/Sightings fix**
- [ ] Cluster click handler checks whether `getClusterExpansionZoom()` would actually change the view (below max zoom, greater than current zoom). If not — because points are geographically identical (the common case for camera-linked sightings sharing one exact coordinate) or max zoom is reached — open a **cluster contents list** (thumbnail, species/status, timestamp per sighting) instead of attempting to zoom further. Each list item opens the full Sighting Detail Modal directly.
- [ ] Verified with a camera that has 3+ sightings at its exact location — confirm every one of them is individually reachable, not just the first

**Analytics redesign**
- [ ] Header stat cards: total sightings, total cameras, total species detected, needs-review count, verified %, empty-frame %, documents count
- [ ] Sightings-over-time chart, stacked by verified / auto-tagged / needs-review (unverified data visually distinguished, per `rules.md` §4)
- [ ] Species distribution chart (overall and per-project)
- [ ] Per-camera breakdown: sightings count, empty-frame rate, **last-activity timestamp per camera**
- [ ] Confidence distribution histogram
- [ ] Review-queue health: backlog trend over time, average time-to-verify
- [ ] Location coverage: linked vs. unlocated sightings, with a shortcut into Map filtered to "no location"
- [ ] **Camera-gone-quiet indicator:** a lightweight banner/badge (no new notification infrastructure) surfacing cameras with no new sightings in an unusually long window — computed from the same per-camera data already being aggregated above, not a separate system
- [ ] `memory.md` updated

---

## Phase 7 — Multi-User Collaboration & Concurrency Safety
**Goal:** Real multi-user project workflows — full invite-by-email (including users without existing accounts), and genuine concurrency safety under simultaneous editing. This phase deserves focused, careful implementation and real concurrent-load testing — do not rush it alongside cosmetic work.

**Invite flow**
- [ ] Full invite-by-email using **Supabase Auth's native invite mechanism** (`inviteUserByEmail` or equivalent) — deliberately not a new third-party email service, consistent with this project's existing pattern of reusing infrastructure already in the stack rather than adding dependencies
- [ ] Pending invitation state (sent, not yet accepted) visible in Project Settings
- [ ] Invited user, once they accept, lands in `project_members` with the role they were invited at
- [ ] Full member management UI: invite, change role, remove member — respecting RBAC (a Viewer cannot invite/remove/promote)

**Concurrency safety (the core of this phase — test this for real, not just happy-path)**
- [ ] Optimistic concurrency: a `version` or `updated_at`-based check on writes to sightings, folders, and tags — a stale write is rejected with a clear "this was changed by someone else, please refresh" error, never a silent overwrite
- [ ] Database-level unique constraints (not application check-then-act) preventing duplicate folder/tag names within a project under concurrent creation
- [ ] Multi-step operations (cascade delete, etc.) wrapped in real database transactions
- [ ] Atomic `UPDATE ... WHERE status = 'unprocessed'`-style guards on sighting status transitions, so two concurrent BullMQ workers can never double-process the same sighting
- [ ] Actual concurrent-load test: two sessions editing the same sighting/folder simultaneously, confirm one gets a proper conflict error rather than silent data loss

**Collaboration features (accepted scope)**
- [ ] Append-only activity log per project (who uploaded/verified/edited what, when) — reuses `uploaded_by`/`verified_by` data already tracked, plus a lightweight log table
- [ ] Presence indicators via Supabase Realtime ("N people viewing this project")
- [ ] Comments/annotations on individual sightings

**Explicitly deferred:** offline-friendly PWA shell — real future value, genuinely bigger effort, not this phase

- [ ] `memory.md` updated

---

## Phase 7.5 — Fine-Grained Permission System
**Goal:** Extend the 4-role system with per-member permission overrides, matching the GitHub custom-role / Supabase team-permission pattern. Full spec in `Architecture.md` §3.11 — read it before starting, the permission catalog and default matrix are defined there, don't invent a different one.

- [ ] Migration: `permission_overrides` table per `Architecture.md` §4
- [ ] Centralized `resolvePermission(userId, projectId, key)` function — the ONLY place permission logic is evaluated
- [ ] Existing RBAC middleware migrated to a `requirePermission(key)` pattern using the resolver — audit every existing route that currently hardcodes a role check (e.g. "must be project_lead or admin") and migrate it to a specific permission key, so overrides actually take effect everywhere, not just on new endpoints
- [ ] `permissions.manage_overrides` hardcoded to admin-only, never itself overridable (per §3.11 — this is deliberate, not a gap)
- [ ] API: fetch resolved permissions for a member, catalog of overridable keys, grant/revoke/remove an override — all admin-only
- [ ] Frontend: admin-only permissions panel per project member (role's defaults shown, each catalog key togglable to Default/Granted/Revoked)
- [ ] Frontend: existing upload/download/delete/invite/map-edit UI actions conditionally rendered based on resolved permissions, not just role name
- [ ] Guardrail: action blocked if it would leave the project with zero members holding `members.change_role`/`permissions.manage_overrides`
- [ ] Every override change logged to `activity_log`
- [ ] Manual test: as a non-admin, confirm override-management endpoints are unreachable even with a crafted request, not just hidden in the UI
- [ ] Manual test: grant a researcher `sightings.delete` via override, confirm they can now delete; revoke a project_lead's `folders.manage`, confirm they're now blocked despite their role
- [ ] `memory.md` updated

---

## Phase 8 — Production Hardening, UI/UX Polish, Content & Full App Audit
**Goal:** Runs LAST, after collaboration exists, so it audits everything — not just what existed before Phase 6/7. Expanded to include final UI/UX polish, real content, and document-viewer completion, since all of it belongs in the same "make this production-ready" pass.

**Resilience & hardening**
- [ ] React error boundaries around major layout sections — one broken component must not blank the whole app
- [ ] Custom 404 and 500/error pages
- [ ] Startup environment-variable validation in `apps/api` and `apps/ml-service` — fail fast with a clear message, not a cryptic crash
- [ ] Full manual link/navigation audit — every nav item, button, and internal link clicked, no dead routes, no console errors
- [ ] Re-verification that the rate-limiting/security hardening from `rules.md` §4a still holds after everything built since it was added
- [ ] Accessibility re-check against `Design.md` §7

**Performance fix**
- [ ] Permission panel optimistic updates: toggling a single permission updates the UI immediately from local state, with the actual write happening in the background and only reverting on failure — confirm the current slowness was in fact caused by a full refetch on every toggle (per `Architecture.md`, diagnose before assuming), and fix the actual cause found

**Invite flow correction (per `Architecture.md` §3.10, revised)**
- [ ] Accept/Reject invitation screen, reachable both via email link (new-user signup completion or existing-user magic link) and via an in-app pending-invitations indicator checked on every login
- [ ] `invitations.status` includes `rejected`; only explicit Accept creates a `project_members` row
- [ ] Self-exit (`leave project`) implemented, requiring only baseline membership, going through the same last-admin guardrail as removal
- [ ] Both removal-by-admin and self-exit write to `activity_log`

**Document viewing & CSV (per `Architecture.md` §3.12)**
- [ ] CSV added as a supported upload type
- [ ] In-app tabular viewer (CSV + Excel) in the Documents tab — read-only scrollable grid, client-side parsed
- [ ] PDF/DOCX remain download-only — no viewer built for these, out of scope

**Real content pass**
- [ ] Landing page copy finalized with real, accurate project description — no placeholder/lorem-ipsum content
- [ ] About page reflects the actual platform per `PRD.md` §2 Vision
- [ ] Support page has real contact/process information
- [ ] Settings and Profile pages fully functional with real fields, no stub UI
- [ ] Privacy Policy and Terms of Service pages, linked in the footer alongside About/Support

**Security addition**
- [ ] 2FA via Supabase Auth's native MFA support

**Final verification**
- [ ] Full end-to-end pass across every page (landing, auth, dashboard, Explorer, map, documents, analytics, settings, profile, about, support) with no console errors, no broken renders, no stuck loading states
- [ ] `memory.md` updated with a full audit summary — what was found and fixed, not just "audit complete"

---

## Phase 9 — Testing, Deployment & Documentation (Final — after Presentation 1)
**Goal:** Project is fully deployed with Phase 5, 6, 7, and 8 included, demoable for the final presentation, and documentation is submission-ready. *(This redeploys/updates the same Oracle VM stood up in Phase 4.9 — that phase was an interim deploy, this is the full one.)*

- [ ] Critical-path tests passing (auth/RBAC, detect→classify pipeline) per `rules.md` §6
- [ ] Oracle Cloud Always Free VM provisioned on the **Ampere A1 (ARM)** shape, not AMD Micro, per `Architecture.md` §6.2
- [ ] ARM64 compatibility confirmed for all pinned `apps/ml-service/requirements.txt` packages (PyTorch, OpenCV/Pillow) — flag and resolve any without ARM wheels before proceeding
- [ ] `apps/web`, `apps/api`, `apps/ml-service`, and Redis all containerized and running via a single `docker-compose.yml`
- [ ] Nginx reverse proxy configured — routes `/` to web, `/api/*` to API; `apps/ml-service` is NOT publicly routed (internal Docker network only) — verify by attempting to `curl` its port from outside the VM and confirming it fails
- [ ] Public deployment hardening per `rules.md` §4a: Nginx `limit_req` rate limiting configured; `express-rate-limit` added to `apps/api` (tighter limits on `/auth/login` and upload endpoints specifically); `helmet` middleware added to `apps/api`; CORS on `apps/api` restricted to the actual deployed domain/IP, not `*`; `fail2ban` installed and running on the VM
- [ ] Oracle Security List confirmed to allow only ports 22, 80, 443 — no app-internal ports opened for debugging convenience
- [ ] TLS working via Let's Encrypt/Certbot, auto-renewal configured
- [ ] End-to-end smoke test on the deployed VM: upload → detect → classify → verify → dashboard → export
- [ ] Basic load check: upload a real batch while browsing the app, confirm no unacceptable slowdown from resource contention (per `Architecture.md` §6.3 — this is a known tradeoff of the single-VM shape, worth actually checking, not assuming)
- [ ] README finalized with setup + demo instructions, including VM/Docker deployment steps
- [ ] `memory.md` finalized with full project summary for submission/handoff, including the Vercel → Oracle single-VM deployment decision and reasoning
- [ ] All docs (`PRD.md`, `Architecture.md`, `rules.md`, `Design.md`) reflect what was actually built, not just what was planned

---

## Notes on Using This File

- If scope changes mid-project (a feature gets cut or added), update the relevant phase checklist **and** note the change + reason in `memory.md`. Don't let this file silently go stale.
- If you're an AI agent resuming work and unsure which phase is active, check `memory.md`'s "Current Phase & Status" section first — it's the pointer into this file.