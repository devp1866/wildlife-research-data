# Architecture.md
## Wildlife Research Data Management Platform

> **Purpose:** This is the technical source of truth. Any AI agent or developer must read this before writing code that touches system structure, data flow, or file layout. If you change any of this while building, update this file in the same session — don't let code and docs drift apart.

---

## 1. Tech Stack (final, consolidated)

| Layer | Technology | Notes |
|---|---|---|
| Frontend | Next.js (React) | App Router |
| Styling | Tailwind CSS + ShadCN UI | Design tokens in `Design.md` |
| Charts | Recharts | Analytics dashboards |
| Maps | **Leaflet** (react-leaflet) + OpenStreetMap tiles | GPS sighting plots — decided over Mapbox GL in Phase 5: no API key, no usage-based cost ceiling, consistent with this project's free/self-hostable positioning |
| Map clustering | Supercluster | Client-side clustering of bbox-limited point data — see §3.6 |
| API Gateway | Node.js + Express | All client traffic goes through here |
| Database | **Supabase (Postgres)** | Single database — see §5 on the MongoDB decision |
| Flexible data | Postgres `JSONB` columns | Replaces the originally-planned MongoDB |
| Auth | Supabase Auth (JWT) + custom RBAC middleware | |
| File/Object Storage | **Native AWS S3** | Camera trap images/videos — deliberately kept separate from Supabase, see §1a |
| Job Queue | BullMQ + Redis | Async ML processing, no blocking uploads |
| ML Service | Python + FastAPI | Internal microservice only, not public-facing |
| ML Models | MegaDetector V6 (MDV6-yolov10-e) for detection + fine-tuned classifier (species ID) | Pretrained, not trained from scratch — see §1a-ML for variant/license notes |

**Why Supabase over separate Postgres + MongoDB:** Consolidates auth and database into one platform, reduces operational surface area for a solo/small-team project, and Postgres `JSONB` covers the flexible-metadata use case MongoDB would have handled. Full reasoning logged in `memory.md`.

### 1a-ML. Detection model: MegaDetector V6 (MDV6-yolov10-e)

MegaDetector V6 replaced the original plan of using MegaDetector's earlier
generation. V6 ships as a family of variants (YOLOv9, YOLOv10, and
RT-DETR architectures, each in a "Compact" and "Extra" size) rather than
one fixed model — this project uses **MDV6-yolov10-e** ("Extra" size on
the YOLOv10 architecture).

**Worth knowing when documenting this choice (SRS, viva, etc.):**
- Within the V6 family specifically, **"Extra" is the larger of the two
  sizes, not the smaller one** — "Compact" (MDV6-yolov10-c, ~2.3M
  parameters) is the smaller/faster option. Both are dramatically smaller
  than the older MegaDetector V5 (139.9M parameters) — the "smaller size"
  framing holds true relative to V5, just not relative to the Compact
  variant within V6 itself. If raw size/speed on the resource-constrained
  Oracle VM becomes a problem (see `Architecture.md` §6.3's noted resource
  contention tradeoff), MDV6-yolov10-c is the variant to fall back to, not
  a different architecture.
- MDV6-yolov10-e is the model the MegaDetector team recommends as the
  default starting point, which supports "better accuracy" as a reason for
  this choice independent of the size question above.
- **Licensing:** the YOLOv10-based V6 variants are distributed under
  **AGPL-3.0** (an Ultralytics licensing term), unlike MIT/Apache-licensed
  parts of the MegaDetector ecosystem. AGPL-3.0 has network-use source
  disclosure obligations that don't meaningfully affect a college
  submission, but are genuinely relevant if this project is ever deployed
  as a real service beyond the coursework — worth a line in the SRS's
  licensing/assumptions section, and worth re-checking before any future
  "scale this into a real product" decision.

---

### 1a. Why native AWS S3 instead of Supabase Storage

Storage is deliberately **not** on Supabase. This is a conscious choice, not an oversight: using native AWS S3 for object storage gives real, direct exposure to AWS (IAM roles/policies, bucket configuration, presigned URLs, lifecycle rules) rather than a managed abstraction over it — worthwhile experience beyond this project, and a reasonable thing to defend in a viva as "chose the industry-standard tool where the learning value justified the extra integration work." Practically: Supabase (Postgres + Auth) and AWS S3 (object storage) are two separate providers, connected only through `storage.service.ts` in the API layer. AWS credentials (access key, secret, bucket name, region) are supplied via `.env` — see `rules.md` §4 for how they're handled.

---

## 2. High-Level Architecture

```
┌──────────────────────────────────────────────────┐
│  Frontend — Next.js (apps/web)                    │
│  Dashboard · Explorer (folders/tags) · Map ·       │
│  Upload UI · Analytics                             │
└───────────────────┬────────────────────────────────┘
                    │ REST (Axios) + JWT
┌───────────────────▼────────────────────────────────┐
│  API Gateway — Node.js/Express (apps/api)          │
│  - Auth verification + RBAC middleware              │
│  - CRUD: projects, sightings, folders, tags         │
│  - Enqueues ML jobs (BullMQ)                        │
│  - Never runs ML inference itself                   │
└──────┬───────────────────────────┬───────────────────┘
      │                           │
┌──────▼──────┐  ┌─────▼──────┐  ┌───────▼─────────────────┐
│  Supabase     │  │  AWS S3      │  │  BullMQ + Redis          │
│  - Postgres DB │  │  Camera trap  │  │  Job queue for async     │
│  - Auth         │  │  images/videos │  │  image processing         │
└────────────────┘  └────────────────┘  └───────┬─────────────────┘
                                                 │
                                        ┌───────▼─────────────────┐
                                        │  ML Service — FastAPI     │
                                        │  (apps/ml-service)         │
                                        │  - MegaDetector (detect)    │
                                        │  - Classifier (species ID)   │
                                        │  - Stateless, horizontally    │
                                        │    scalable                    │
                                        └─────────────────────────────┘
```

**Service boundary rule:** The Node API is the only thing the frontend talks to. The FastAPI ML service is internal-only, called by Node (directly or via queue worker), never called from the browser. This boundary must not be crossed — see `rules.md`.

---

## 3. Core App Flows

### 3.1 Upload → Detection → Classification Flow
1. User uploads image(s)/video(s) via frontend Upload UI. At upload time (or as a project-level default setting), the user chooses an **empty-frame policy**: `keep` or `discard` — see below.
2. Node API receives file, uploads to **AWS S3**, creates a `sightings` row with `status = 'processing'`
3. Node API pushes a job to BullMQ (`detect-species` queue) with the S3 object key + sighting ID + the chosen empty-frame policy
4. A worker process picks up the job, calls FastAPI `/detect` (MegaDetector):
   - If an animal **is** detected, proceed to step 5.
   - If **no** animal is detected, the frame is *not* discarded by default. It's marked `status = 'empty'` and remains in the dataset — visible in the Explorer, filterable, and exportable. Empty frames are genuinely useful (negative examples for future classifier fine-tuning, proof of camera uptime, etc.), so silently deleting them is the wrong default.
   - If the user's empty-frame policy for this upload was set to `discard`, the worker instead deletes the S3 object and removes the `sightings` row — nothing is kept. This is opt-in, not the default.
5. If animal detected, worker calls FastAPI `/classify` on the cropped region
6. Worker writes results back to `sightings.metadata` (JSONB): species guess, confidence score, bounding box
7. If confidence is below threshold, `status = 'needs_review'`; otherwise `status = 'auto_tagged'`
8. Frontend polls/subscribes for status updates and updates the UI

**Empty-frame policy setting:** stored per-project as a default (`projects.empty_frame_policy`, enum `keep` | `discard`, default `keep`), with an optional override per upload batch. Changing the project default does not retroactively affect already-processed sightings.

### 3.2 Human Verification Flow
1. Researcher opens "Needs Review" view (filtered by `status`)
2. Confirms or corrects the species tag
3. On confirmation, `status = 'verified'`, `verified_by` and `verified_at` are set
4. Verified data feeds analytics — unverified AI guesses should be visually distinguished in dashboards, never silently treated as ground truth

### 3.3 Organization Flow (Folders + Tags)
1. Every sighting has exactly one `folder_id` (or null = root/unfiled) — file-manager style, one location
2. A sighting can have many `tags` via the `sighting_tags` join table — cross-cutting classification
3. Explorer UI lets users filter by folder AND tag combination simultaneously
4. Folder tree is self-referencing (`parent_folder_id`) — rendered recursively on the frontend

### 3.4 Auth & Access Flow
1. Supabase Auth issues JWT on login
2. Node API middleware verifies JWT on every request
3. RBAC middleware checks the user's role **within the specific project** being accessed (role is project-scoped, not just global) — a user can be a Project Lead on Project A and a Viewer on Project B
4. All Postgres queries are additionally scoped by `org_id` / `project_id` — never trust the frontend to filter correctly; enforce at the API layer

### 3.5 Sightings Export Flow (Excel)
1. User triggers export from Explorer, scoped to whatever folder/filter is currently active (not always the whole project)
2. API streams an `.xlsx` workbook (not built fully in memory) with one row per matching sighting
3. **The "Image Link" column points back into the app** (`/projects/:id/sightings/:sightingId`), not a raw S3 presigned URL — presigned URLs expire in hours, and a spreadsheet someone opens weeks later would otherwise have dead links. Clicking the link generates a fresh presigned URL on demand
4. Two delivery paths share the same generation logic: direct download response, or "Save to Documents" (written through `storage.service.ts`, creates a `documents` row so it appears in the Documents tab)
5. Empty result sets still produce a valid file with headers — never an error for "no data matched"

### 3.6 Map Flow (Phase 5)
1. **Location resolution at write-time:** if a sighting has a manual location override, use it (`location_source = manual`); otherwise inherit the parent camera's `location` (`location_source = camera`). This resolution happens once, at write-time, not recomputed on every read.
2. **Viewport-scoped fetching:** the frontend requests only points within the current map bounding box (`GET /projects/:id/map/sightings?bbox=...`), never the whole project's points at once. This is a PostGIS bounding-box query (`&&` operator) against a **GIST index** on the `location` column — the index is what keeps this fast as data grows; without it, this query degrades badly at scale.
3. **Client-side clustering via Supercluster** — the bbox-limited point set (lightweight fields only: id, lat/lng, species, status, thumbnail key) is clustered in the browser. Full sighting detail is fetched separately, only when a marker's popup is actually opened — never embedded in the bulk response.
4. **"Live" behavior:** a Supabase Realtime subscription (scoped to the active project) listens for relevant `sightings` changes. On a relevant event, the frontend re-fetches the current viewport rather than hand-patching individual markers/clusters — deliberately simpler and less bug-prone than fine-grained client-side state surgery, at the cost of a small extra network round-trip per update, which is the right tradeoff for reliability over cleverness here.
5. **Sightings with no location** are never silently dropped from view — they're counted and surfaced ("N sightings have no location set") rather than just missing from the map with no explanation.
6. **GeoJSON export** reuses the same bbox/filter query pattern as the Excel export in §3.5 — one consistent "export what's currently filtered" convention across both formats, not two different approaches.

**Explicitly deferred (documented, not forgotten):** continuous GPS telemetry ingestion (no data source exists in this app); sensitive-species coordinate fuzzing/generalization for conservation-status-flagged species (a real technique used by platforms like eBird — logged in `PRD.md` §6 as a future enhancement, not built now).

### 3.7 Post-Hoc Location Editing, Detail Display & Filtering (Phase 5 follow-up)
- **Manual location at upload time:** the upload flow supports either selecting a camera OR setting a manual location for the whole batch (click-on-map, reusing the same LocationPicker component as everywhere else) — the two are mutually exclusive per batch, matching the resolution rule in §3.6.
- **Editing after the fact:** the write-time resolution rule in §3.6 already anticipated edits ("when a sighting is created *or edited*"). A sighting's camera link and/or manual override can be changed post-upload — changing the camera recalculates location from the new camera (if no manual override is active); setting a manual override takes precedence regardless of camera_id and persists until cleared. Clearing an override reverts to the linked camera's location, or to "no location" if there isn't one. No new resolution logic — this exposes the existing rule as an edit action instead of only a creation-time one.
- **Sighting detail display:** coordinates are shown (monospace, per `Design.md` §3's existing rule that GPS/data values use the monospace type role — this wasn't consistently applied yet) along with their source (linked camera name, or "manually set"). A sighting with no location shows a clear "No location set" state with an action to add one — never a blank/broken-looking coordinate field.
- **Filtering:** `camera_id` (including an explicit "Unlinked/Manual" option) and a location-status filter (has location / no location) are available anywhere the existing folder/tag/species/date filter bar appears (Explorer, Map, Analytics) — same query-param convention as every other filter, not a separate mechanism.
- **Export:** Camera name and coordinates are added as columns to the existing Excel export (§3.5) and included in GeoJSON feature properties — using data that already exists, not a new export path.

### 3.8 Map Cluster Interaction (Phase 6 fix)
Sightings sharing one camera share that camera's exact coordinates by design (per §3.6) — this means Supercluster clusters can contain points that are geographically identical and can never visually separate by zooming further. The click handler must check whether `getClusterExpansionZoom()` actually changes the view; if not (identical points, or max zoom reached), it opens a **cluster contents list** (thumbnail + species/status + timestamp per sighting, each linking to the full Sighting Detail Modal) instead of attempting a zoom that will never resolve anything. Treat this as the primary interaction for camera-linked clusters, not just a fallback — it will be the common case, not an edge case.

**Two specific root causes identified after the first implementation attempt (both must be fixed, not just the symptom):**

1. **Only one sighting shows per cluster:** the list must be built from `supercluster.getLeaves(clusterId, Infinity)` (enumerating every individual point in the cluster), not from the cluster feature's own aggregated properties or a single representative point. If the count shown doesn't match the cluster's `point_count`, this is still broken.

2. **Stale image on switching between sightings (a client-side race condition):** the detail view fetches sighting data (fast — often already available) and the presigned image URL (slower — a separate on-demand call, per the Phase 4.5 pattern) as two independently-timed async operations. When a user switches sightings quickly, an in-flight image fetch for the *previous* sighting can resolve *after* the new sighting's text data has already rendered, silently overwriting the image with stale content while every other field is correct. This is the exact mechanism behind "info updates but the image doesn't." Fix requires a single centralized "select sighting" function that every entry point (cluster list, marker click, in-modal next/prev, Explorer grid) funnels through — not separate fetch logic duplicated per entry point — which: (a) synchronously clears/resets the displayed image to a loading state the instant selection changes, before any fetch resolves; (b) tags each fetch with the sighting ID it's for for; (c) discards any response that resolves after the selection has since moved on to a different sighting; (d) applies all fields (image, species, confidence, timestamp, tags) to state together, atomically, from one resolved response — not as independent partial updates arriving at different speeds.

### 3.9 Concurrency Safety (Phase 7)
Multi-user editing introduces real race conditions that don't show up in casual single-user testing — this section exists so the pattern is documented, not reinvented ad hoc per table.
- **Optimistic concurrency:** writes to `sightings`, `folders`, and `tags` check a `version`/`updated_at` value the client last read. A write against a stale version is rejected with a distinguishable error (never a silent overwrite) so the client can show "this was changed by someone else, please refresh."
- **Database constraints over application logic:** duplicate-name prevention for folders/tags within a project uses a unique constraint, not a check-then-insert pattern in application code, which is inherently racy under concurrent requests.
- **Transactions around multi-step writes:** cascade delete and any other multi-table operation runs inside a real database transaction — a failure partway through must not leave orphaned rows.
- **Atomic status transitions:** the BullMQ worker updates a sighting's status using `UPDATE ... WHERE status = 'unprocessed'` (or equivalent conditional update), not a read-then-write pattern, so two workers can never both pick up and process the same sighting.

### 3.10 Invite Flow & Collaboration Features (Phase 7, revised)
**Corrected design — the original version below had a real gap: it implied an existing user could be auto-added to `project_members` without explicit consent. Consent is required either way, new user or existing.**

- **`invitations` table**: `id`, `project_id`, `email`, `role`, `invited_by`, `status` (`pending | accepted | rejected | expired | revoked`), `created_at`, `accepted_at`. Created the moment an invite is sent, independent of whether the invitee has an account yet.
- **New user (no existing account):** `supabase.auth.admin.inviteUserByEmail` (service role key, server-side only) creates the account and sends an email with a signup link. On completing signup, the person is routed to an in-app **Accept/Reject Invitation** screen — signing up does NOT by itself create a `project_members` row.
- **Existing user (has an account already):** `inviteUserByEmail` is not usable here — it's built for account creation, not for notifying an existing user, and calling it against an existing email will error. Instead: create the `invitations` row, and send a **Supabase magic-link email** (`signInWithOtp`, with `emailRedirectTo` pointing at the invite's Accept/Reject page) — still native Supabase Auth, no new email service dependency. Clicking the link signs them in (if needed) and lands directly on the accept/reject screen.
- **In-app fallback, both cases:** pending invitations for the logged-in user's email are checked on every login (not just signup) and surfaced as a visible in-app notification/inbox item — the email link is a convenience, not the only path, in case it's missed or expired.
- **Only an explicit Accept** creates the `project_members` row at the invited role and marks the invitation `accepted`. **Reject** marks it `rejected`, no membership created.
- **Revoking a pending invite** (by the inviter, before it's accepted or rejected) flips status to `revoked` — no `project_members` row ever existed, nothing else to undo.
- **Mutual exit — both directions are first-class:**
  - A project member with `members.remove` may remove another member (existing capability).
  - **Any member may voluntarily leave a project themselves** (`POST /projects/:id/leave` or equivalent) — this requires only baseline membership, not `members.remove`, since removing yourself is a different, lower-risk action than removing someone else.
  - Both paths go through the **same guardrail** already defined for role changes: an action that would leave the project with zero members holding `members.change_role`/`permissions.manage_overrides` is blocked — a sole admin cannot leave (or be left with no path to recover access) without transferring that responsibility first.
  - Both paths write to `activity_log`.
- **Activity log:** every write to sightings/folders/tags/documents/cameras/membership that matters for accountability appends a row to `activity_log` (§4) — additive and append-only, must never block or slow down the primary write it's logging.
- **Presence:** a Supabase Realtime presence channel scoped per-project, showing which project members currently have it open — purely informational, no write-locking or access-control behavior tied to it.
- **Comments:** `sighting_comments` (§4) are simple, project-member-only, RBAC-scoped the same as any other write to a sighting's related data.

### 3.11 Fine-Grained Permission System (Phase 7.5)
Extends, does not replace, the existing 4-role system (`viewer`, `researcher`, `project_lead`, `admin`) from Phase 7. Each role has a **default permission set**; an `admin` can grant or revoke individual permissions per member, per project — matching the GitHub custom-role / Supabase team-permission pattern.

**Not every check belongs in the overridable catalog.** Some actions are low-risk, easily-reversible, everyday collaborative actions where no admin would realistically want to grant/revoke that *specific* capability for one person — comments being the original example. For these, use `requireMembership({ minRole })`, a simple role-floor check, instead of adding catalog bloat. Resolved examples (Phase 7.5 mapping pass):
- Applying/removing an existing tag on a sighting or document → `requireMembership({ minRole: 'researcher' })`, NOT `tags.manage` (which is reserved for tag *definition* CRUD — creating/renaming/deleting a tag across the project, the higher-blast-radius action)
- Editing a sighting's notes-only fields → `requireMembership({ minRole: 'researcher' })`
- Renaming a document → `requireMembership({ minRole: 'researcher' })`
- Revoking a *pending* invite → `members.invite` (no `project_members` row exists yet for a pending invite, so this is invite-lifecycle, not `members.remove`)
- Bulk-moving sightings between folders → `folders.manage` (a deliberate tightening from broader prior access — this is a structural/organizational action, not a sighting-lifecycle one; use an override to restore it for specific trusted researchers if needed)

**Multi-concern endpoints need field-aware checks, not one blanket permission.** `PATCH /sightings/:id` covers both notes and location — if the request body includes `location`/`camera_id`, require `map.edit_location`; otherwise fall back to the baseline researcher-floor check above. Any endpoint that touches more than one concern-area should be audited for this same issue rather than gated by a single check that's only correct for one of its code paths.

**Permission catalog** (the fixed list of overridable capabilities):
`sightings.upload`, `sightings.download`, `sightings.delete`, `sightings.verify`, `map.edit_location`, `folders.manage`, `tags.manage`, `cameras.manage`, `documents.upload`, `documents.download`, `documents.delete`, `project.edit_settings`, `project.delete`, `members.invite`, `members.remove`, `members.change_role`. Plain viewing (sightings/map/analytics) is baseline membership access, not part of this overridable set.

**One meta-permission is never overridable, on purpose:** `permissions.manage_overrides` (who can grant/revoke overrides at all) is hardcoded to `admin` only — if this were itself delegatable, a non-admin could be granted the ability to grant themselves admin-equivalent power, an escalation loop. This is a deliberate, permanent exception, not an oversight to "fix" later.

**Default role → permission matrix** (implement this baseline; if it changes, the change and reasoning belong in `memory.md`, not silent drift):
- `viewer`: none of the catalog above (view-only, via baseline membership)
- `researcher`: `sightings.upload`, `sightings.download`, `documents.upload`, `documents.download`
- `project_lead`: everything `researcher` has, plus `sightings.delete`, `sightings.verify`, `map.edit_location`, `folders.manage`, `tags.manage`, `cameras.manage`, `documents.delete`, `members.invite`
- `admin`: everything, including `project.delete`, `members.remove`, `members.change_role`, `permissions.manage_overrides`

**Resolution rule (single source of truth, used everywhere — no duplicated logic per route):**
```
resolvePermission(userId, projectId, key):
  role = project_members role for (userId, projectId)
  if role is null → deny (not a member)
  override = permission_overrides row for (projectId, userId, key), if any
  if override exists → return override.effect == 'grant'
  return key in ROLE_DEFAULTS[role]
```
Deny-by-default: an unrecognized or future permission key not yet added to any role's defaults resolves to denied, never allowed.

**Guardrails (test these explicitly, not just the happy path):**
- Only `admin` may call override-management endpoints — enforced via the permission system checking `permissions.manage_overrides` on those endpoints themselves.
- A project may never end up with zero members holding `members.change_role`/`permissions.manage_overrides` — block an action that would remove the last such member, the same category of footgun as GitHub blocking removal of a repo's last owner.
- Every override grant/revoke is written to `activity_log` (Phase 7) — who changed what, for whom, when.

### 3.12 Document Viewing & CSV Support (production polish)
- **CSV added as a supported upload type** alongside the existing PDF/XLSX/XLS/DOCX/DOC (per `Architecture.md` §4's `documents` table — no schema change needed, just an additional accepted MIME type in upload validation).
- **In-app tabular viewer for CSV and Excel** (a real addition — Phase 4.9 originally deferred any in-document preview): parsed client-side (reuse a library already reasonable for this stack, e.g. a lightweight CSV parser and SheetJS for `.xlsx`/`.xls`) and rendered as a scrollable read-only grid within the Documents tab, rather than requiring a download to view contents. PDF/DOCX remain download-only for now — building a viewer for those is a larger, separate effort not in scope here.
- **Deferred, logged, not built now:** automated analysis/AI-generated insights from uploaded Excel/CSV data. Real, worthwhile idea — but it's new-dependency scope (an LLM API, cost, latency, a new failure surface) landing right as the project moves into hardening and final deployment rather than feature-adding. Logged in `PRD.md` §6 as a future enhancement, not built this phase.

---

## 4. Database Schema Summary

Full schema lives in migration files (`apps/api/src/db/migrations/`), not duplicated here to avoid drift. Summary of core tables:

- `organizations` — top-level tenant boundary
- `users` — linked to Supabase Auth
- `project_members` — join table: user ↔ project ↔ role (this is where RBAC role actually lives)
- `projects` — belongs to an organization; includes `empty_frame_policy` (`keep` | `discard`, default `keep`)
- `species` — reference table (common name, scientific name, conservation status)
- `sightings` — core data table: project_id, species_id (nullable until classified), folder_id, `s3_object_key`, location (geography point), `location_source` (`camera` | `manual` — see §3.6), timestamp, `metadata JSONB`, `status` (`unprocessed | processing | empty | needs_review | auto_tagged | ml_failed | verified`)
- `folders` — self-referencing tree, scoped to a project. Shared by both `sightings` and `documents` — one folder hierarchy, two content types filtered into separate tabs at the UI layer (Explorer vs. Documents), not two separate hierarchies
- `tags` — scoped to a project. Shared by both `sighting_tags` and `document_tags`
- `sighting_tags` — join table, many-to-many
- `cameras` — physical camera trap devices, location, install date, `is_demo` (boolean, default false — flags placeholder/demo cameras registered for showcasing the app without live field hardware; purely a labeling field, does not change location resolution logic in §3.6. A sighting's demo status is derived from its linked camera's `is_demo` — not duplicated onto `sightings`, single source of truth)
- `documents` — general file storage (PDF/Excel/Word), deliberately separate from `sightings`: project_id, folder_id, `s3_object_key`, filename, file_type, file_size, uploaded_by, uploaded_at. No ML-pipeline fields (status/confidence/etc.) — those are meaningless for a document and were kept off this table on purpose rather than adding a pile of nullable columns to one shared table
- `document_tags` — join table, many-to-many, mirrors `sighting_tags`
- `invitations` — project_id, email, role, invited_by, status (`pending | accepted | rejected | expired | revoked`), created_at, accepted_at — the bridge between "invite sent" and "account exists," per §3.10
- `permission_overrides` — project_id, user_id, permission_key, effect (`grant | revoke`), granted_by, created_at. Unique constraint on (project_id, user_id, permission_key). Per §3.11 — resolved on top of the member's role default, never a replacement for it
- `activity_log` — append-only: project_id, user_id, action, target_type, target_id, timestamp. Powers the Phase 7 activity feed; never updated after insert, only ever inserted into
- `sighting_comments` — project collaboration: sighting_id, user_id, body, created_at
- `sightings`, `folders`, `tags` each carry a `version` (or reuse `updated_at`) column for the optimistic concurrency check described in §3.9 — added via migration in Phase 7, not a new table

**Rule:** any schema change must be a migration file, and must be logged in `memory.md` with a one-line reason. No silent schema drift.

---

## 5. Folder & File Structure

```
wildlife-research-platform/
├── apps/
│   ├── web/                          # Next.js frontend
│   │   ├── app/
│   │   │   ├── (auth)/
│   │   │   │   ├── login/
│   │   │   │   └── register/
│   │   │   ├── (dashboard)/
│   │   │   │   ├── dashboard/
│   │   │   │   ├── uploads/
│   │   │   │   ├── explorer/         # folder/tag file-manager view
│   │   │   │   ├── species/
│   │   │   │   ├── analytics/
│   │   │   │   ├── projects/
│   │   │   │   └── settings/
│   │   │   ├── layout.tsx
│   │   │   └── globals.css
│   │   ├── components/
│   │   │   ├── ui/                   # ShadCN primitives — do not hand-edit generated ones
│   │   │   ├── explorer/             # folder tree, tag chips, file grid
│   │   │   ├── charts/
│   │   │   ├── map/
│   │   │   └── upload/
│   │   ├── lib/
│   │   │   ├── api-client.ts
│   │   │   ├── supabase-client.ts
│   │   │   └── utils.ts
│   │   ├── hooks/
│   │   ├── types/
│   │   └── public/
│   │
│   ├── api/                          # Node.js/Express backend
│   │   ├── src/
│   │   │   ├── routes/
│   │   │   ├── controllers/
│   │   │   ├── services/
│   │   │   │   ├── ml-client.service.ts
│   │   │   │   ├── storage.service.ts
│   │   │   │   └── queue.service.ts
│   │   │   ├── middleware/
│   │   │   │   ├── auth.middleware.ts
│   │   │   │   ├── rbac.middleware.ts
│   │   │   │   └── error.middleware.ts
│   │   │   ├── db/
│   │   │   │   ├── supabase.ts
│   │   │   │   └── migrations/
│   │   │   ├── jobs/                 # BullMQ workers
│   │   │   ├── config/
│   │   │   └── server.ts
│   │   └── package.json
│   │
│   └── ml-service/                   # Python FastAPI microservice
│       ├── app/
│       │   ├── main.py
│       │   ├── routers/
│       │   │   ├── detect.py
│       │   │   └── classify.py
│       │   ├── models/
│       │   │   ├── megadetector/
│       │   │   └── classifier/
│       │   ├── services/
│       │   └── schemas/
│       └── requirements.txt
│
├── packages/
│   ├── types/                        # shared TS types between web and api
│   └── config/                       # shared eslint/tsconfig
│
├── docs/
│   ├── PRD.md
│   ├── Architecture.md
│   ├── rules.md
│   ├── phases.md
│   ├── Design.md
│   └── memory.md
│
├── .env.example
└── package.json
```

**Rule:** New top-level folders require a reason logged in `memory.md`. Don't scatter files outside this structure.

---

## 6. Deployment Shape (revised — single Oracle Cloud VM)

> **Change log:** the original plan below split each service across a
> separate managed provider (Vercel, a managed Node host, an independently
> scaled ML container, managed Redis) so each piece could scale on its own.
> That plan is **no longer what's being deployed** — Vercel's model doesn't
> support running Node/Python long-lived services the way this stack
> needs, so the whole app (frontend, API, ML service, Redis) now runs on a
> **single Oracle Cloud Infrastructure (OCI) Always Free VM** instead. This
> is a real architectural tradeoff, not just a hosting swap — see §6.3.

### 6.1 What stays the same
- **Database/Auth:** Supabase managed — unaffected by this change
- **Object Storage:** AWS S3 bucket, IAM user scoped to that bucket only — unaffected by this change
- The service boundary rule in §2 (frontend never calls the ML service directly, only through the Node API) still applies — it's enforced by which ports Nginx exposes, not by which cloud the services happen to run on

### 6.2 What changes — single-VM shape

- **Compute:** One OCI Always Free VM. Use the **Ampere A1 (ARM) shape**, not the AMD Micro shape — Always Free includes up to 4 OCPUs / 24GB RAM total on Ampere A1, versus roughly 1GB RAM on the AMD Micro shapes. The ML service (PyTorch + MegaDetector) will not run acceptably in ~1GB RAM; this decision matters, don't default to the AMD shape without re-checking this.
  - **ARM compatibility check required:** PyTorch and OpenCV both publish ARM64 wheels, but confirm the exact versions pinned in `apps/ml-service/requirements.txt` (per `rules.md` §1) have ARM64 builds available before relying on this shape — if a pinned version lacks an ARM wheel, either bump the pin or build from source, and log whichever happened in `memory.md`.
- **Containerization:** All three apps (`apps/web`, `apps/api`, `apps/ml-service`) plus Redis run as separate Docker containers via a single `docker-compose.yml` at the repo root. Containerizing (rather than running bare with PM2) keeps each app's dependencies isolated on a shared VM, which matters more here than it would across separate hosts.
- **Reverse proxy:** Nginx runs on the VM (bare or containerized) and is the only thing exposed on ports 80/443. It routes:
  - `/` → `apps/web` (Next.js, running via `next start`, not `next dev`)
  - `/api/*` → `apps/api` (Express)
  - `apps/ml-service` is **not** routed by Nginx at all — it stays reachable only on the Docker internal network, called by `apps/api`/the BullMQ worker exactly as before. This is what keeps the service boundary rule in §2 real rather than theoretical.
- **TLS:** Let's Encrypt via Certbot, auto-renewed, terminated at Nginx.
- **Process resilience:** Docker Compose's `restart: unless-stopped` policy on each service covers crash recovery — don't also add PM2 inside the containers, pick one supervisor mechanism, not both.
- **Redis:** self-hosted in a container on the same VM (no separate managed Redis) — acceptable at this scale, but means Redis now competes for the same RAM/CPU as everything else. Watch this specifically if BullMQ concurrency (bumped to 5 in Phase 4.5) causes memory pressure.

### 6.3 Tradeoffs this introduces (log these, don't pretend they don't exist)

- **No independent scaling.** The whole point of the ML service being separate (per §2) was so it could scale independently. On one VM, it can't — if ML inference is running, it's consuming the same CPU/RAM the API and frontend need. Acceptable for a college submission and demo load; would need revisiting before any real research-org deployment.
- **Single point of failure.** One VM going down takes down everything, including Supabase/S3-independent parts. Previously, a Node host outage wouldn't take down the ML service or vice versa.
- **Resource contention under concurrent upload + inference load.** Worth actually load-testing (upload a real batch while the frontend is in use) rather than assuming it'll be fine, given the Always Free tier's fixed resource ceiling.
- **Free tier is not guaranteed capacity forever** — Oracle's Always Free terms can change; this is fine for a project submission timeline, but don't treat it as a permanent home if this ever becomes a real deployment for a research group.

This is a legitimate, defensible choice for a capstone submission — cheap, real cloud experience, genuinely deployed and reachable by URL. Just don't describe it in your report as equivalent to the original scaled-microservices plan; describe it as a conscious simplification with known tradeoffs, which is a stronger thing to say in a viva than pretending nothing changed.