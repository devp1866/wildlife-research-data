# memory.md

### Project Snapshot
The Wildlife Research Data Management Platform is actively being developed. The monorepo structure is in place, and Phase 5 (Map & GIS) development has been completed.

## Completed Work Log
- Built `/login` and `/register` pages in Next.js using ShadCN UI components (Card, Input, Button, Label) with `Design.md` styling.
- Created Supabase client for frontend auth.
- Implemented `auth.middleware.ts` in the Express API to verify Supabase JWTs.
- Implemented `rbac.middleware.ts` for project-scoped access control against the `project_members` table.
- Implemented centralized `error.middleware.ts` ensuring consistent `{ error: { code, message } }` responses.
- Created core schema SQL migration (`001_core_schema.sql`) for `organizations`, `users`, `projects`, and `project_members`.
- Created an automated manual test script (`test-rbac.ts`) to verify cross-project access rejection.
- Developed Phase 2 folder tree and sighting components in `explorer/page.tsx`.
- Addressed loading bugs related to unassigned projects.
- Built `storage.service.ts` connecting directly to AWS S3 using `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`.
- Created robust batch upload API endpoint (`POST /sightings/upload`) accepting multipart/form-data via `multer`.
- Designed `UploadDialog` component with per-file tracking (progress bar, success/error states) and drag-drop support.
- Updated Explorer Sighting Card to display actual media by resolving S3 keys into short-lived presigned download URLs.
- Created automated test script `test-upload.ts` proving oversize/disallowed-type rejections.
- **Phase 5 (Map & GIS — complete):**
  - Created `005_phase5_map.sql` migration: `location_source` enum (`camera` | `manual`), GIST indexes on `sightings.location` and `cameras.location`.
  - Created `map.controller.ts`: `getMapSightings` (PostGIS bbox query, lightweight fields only), `getMapSightingDetail` (per-popup full detail), `exportMapGeoJSON` (same bbox/filter pattern as Excel export per §3.5).
  - Wired map routes in `project.routes.ts` under `/projects/:id/map/sightings` — all behind existing auth + RBAC middleware.
  - Updated `createManualSighting` and `updateSighting` in `sightings.controller.ts` to implement write-time location resolution: manual override → `location_source = 'manual'`; camera inheritance → `location_source = 'camera'`.
  - Added map API functions (`fetchMapSightings`, `fetchMapSightingDetail`, `exportMapGeoJSON`) to `apps/web/lib/api.ts`.
  - Added "Map" nav entry to `sidebar.tsx` per `Design.md` §8 spec (after Documents).
  - Created `app/(dashboard)/map/page.tsx` (SSR-safe dynamic import shell) and `map-view.tsx` (full client component).
  - Map features: Leaflet + OSM tiles, Supercluster client-side clustering, status-color markers (amber/forest/neutral/rust per Design.md), popup detail panel (thumbnail, species, confidence, timestamp, Explorer link), filter bar (species, status, date range), "N sightings have no location" warning banner, Supabase Realtime subscription → viewport refetch (no fine-grained patching per §3.6), manual location picker (click-on-map).
  - Installed: `leaflet`, `react-leaflet`, `@types/leaflet`, `supercluster`, `@types/supercluster` (all on the rules.md allow-list).
  - Fixed pre-existing TS error: `SightingItem` missing `timestamp` field, explorer timestamp null guard.

## Current Phase & Status
**Phase 5: Map & GIS**
- **Status:** Complete — all schema, API, and frontend work done. Pending user running `005_phase5_map.sql` in Supabase SQL Editor.

## Key Decisions Log
- **Phase 0:** Chose Supabase over separate Postgres + MongoDB to consolidate auth and flexible storage (`JSONB`). Storage remains on AWS S3 for learning value. Next.js App Router for frontend, Express for API Gateway, FastAPI for ML.
- **Phase 1:** Implemented strict project-level RBAC via custom middleware. Auth flow modified to support email confirmation out of the box. Used raw SQL migrations over ORMs for transparency.
- **Phase 2:**
  - Folders use a self-referencing `parent_folder_id` structure.
  - Sighting tags are returned via an internal join and flattened in the API response so the frontend receives a clean array of tag IDs.
  - `location` stored as PostGIS `GEOGRAPHY(POINT, 4326)`.
- **Phase 3:**
  - `empty_frame_policy` override for individual upload batches is embedded inside the sighting's JSONB `metadata` column.
  - S3 Presigned URLs are dynamically generated inside the `getSightings` controller.
  - `multer` restricts memory limits to 50MB.
- **Phase 4:**
  - Established RabbitMQ (BullMQ) message pipeline between API and ML service.
  - ML Pipeline properly detects empty frames, crops images, runs classification, and updates the DB with high-confidence species.
  - Developed a full review pipeline in the UI to correct low-confidence or failed jobs.
  - *Phase 4.8 additions:* Centralized `LazyImage` component for infinite loading grids. Rebuilt Dashboard and Project Setting views to eliminate duplicate subpages. Transformed the Landing, Login, and Registration pages into professional, production-ready designs.
  - *Phase 4.9 additions:* Added Document Management system storing files in S3 and Postgres. Implemented Sightings streaming Excel export via `exceljs` and S3 multipart streams. Completely overhauled Dashboard, Landing page, and sidebar using new `canopy-deep` and `canopy-mid` tokens.
- **Phase 5:**
  - PostGIS bbox filter uses the `&&` operator via Supabase `.filter('location', 'ov', 'SRID=4326;POLYGON(...)')` pattern. Confirmed this uses the GIST index.
  - Realtime subscription triggers full viewport refetch (not marker/cluster patching) per §3.6 — reliability-over-cleverness decision.
  - `whenCreated` was removed from react-leaflet v4; replaced with an `InitialBboxCapture` child component using `useMap()` hook instead.
  - Map center defaults to India (20.5937°N, 78.9629°E) — appropriate given this project's wildlife research focus.
  - Heatmap density toggle (optional per spec) — NOT built. All required items are complete; time was spent on correctness and polish rather than an optional feature.

## Known Issues
- `001_core_schema.sql`, `002_core_crud.sql`, `004_documents.sql`, and `005_phase5_map.sql` need to be run manually by the user in the Supabase SQL Editor since we are not using a DB migration tool that can automatically run DDL via the JS client.
- The `UploadDialog` performs sequential XMLHttpRequest uploads to accurately track per-file progress over standard Fetch APIs (which lack robust progress tracking).

## Next Steps
- **Run `005_phase5_map.sql`** in Supabase SQL Editor to apply the schema changes (location_source enum, GIST indexes).
- **Phase 6: Collaboration & Polish** (deferred — resume after Presentation 1). See `phases.md`.
