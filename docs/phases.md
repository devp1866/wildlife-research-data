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

## Phase 4.8 — UI Refinement & Performance
**Goal:** Finalize the user interface, improve performance, and prepare the core application for production usage.

- [x] Project Settings moved into a seamless Explorer sidebar tab with name syncing and deletion UI.
- [x] Project Switcher UI redesigned for constrained sidebar layouts.
- [x] Dashboard transformed into a functional hub with real-time stats and shortcuts.
- [x] Universal `LazyImage` component implemented across Explorer, Sighting Detail Modal, and Review for smooth performance and IntersectionObserver-based lazy loading.
- [x] Analytics Page created with Recharts for visualizing species distributions and verification status.
- [x] Landing page, Login, and Registration pages refined with professional, production-ready UI.
- [x] Global SEO metadata applied for production readiness.
- [x] `memory.md` and app READMEs updated.

---

## Phase 5 — Map & Export
**Goal:** Map view and data export are functional using verified + auto-tagged data. *(Analytics dashboard moved to Phase 4.7 — see above.)*

- [ ] Map view plots GPS-tagged sightings (Leaflet/Mapbox)
- [ ] CSV export working
- [ ] GeoJSON export working
- [ ] `memory.md` updated

---

## Phase 6 — Collaboration & Polish
**Goal:** Multi-user project workflows feel solid; UI is coherent and presentable.

- [ ] Invite/add collaborators to a project with a specific role
- [ ] Role permissions actually restrict UI actions (not just API — buttons/actions hidden appropriately per role)
- [ ] Empty states, loading states, and error states implemented across all major views (per `Design.md` writing guidance)
- [ ] Responsive check down to mobile width for core flows
- [ ] Full pass against `Design.md` for visual consistency
- [ ] `memory.md` updated

---

## Phase 7 — Testing, Deployment & Documentation
**Goal:** Project is deployed, demoable, and documentation is submission-ready.

- [ ] Critical-path tests passing (auth/RBAC, detect→classify pipeline) per `rules.md` §6
- [ ] Frontend deployed (Vercel or equivalent)
- [ ] API + workers deployed
- [ ] ML service deployed as separate service
- [ ] End-to-end smoke test on deployed environment: upload → detect → classify → verify → dashboard → export
- [ ] README finalized with setup + demo instructions
- [ ] `memory.md` finalized with full project summary for submission/handoff
- [ ] All docs (`PRD.md`, `Architecture.md`, `rules.md`, `Design.md`) reflect what was actually built, not just what was planned

---

## Notes on Using This File

- If scope changes mid-project (a feature gets cut or added), update the relevant phase checklist **and** note the change + reason in `memory.md`. Don't let this file silently go stale.
- If you're an AI agent resuming work and unsure which phase is active, check `memory.md`'s "Current Phase & Status" section first — it's the pointer into this file.