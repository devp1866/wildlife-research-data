# memory.md

## Project Snapshot
The Wildlife Research Data Management Platform is actively being developed. The monorepo structure is in place, and Phase 1 (Auth & Core Schema) development has been completed.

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

## Current Phase & Status
**Phase 4.8: UI Refinement & Performance**
- **Status:** Complete. The UI/UX has been heavily refined across the landing page, auth flows, Dashboard, and Explorer views. Performance has been maximized using a universal `LazyImage` component for virtualized lists. All routing and data interactions are production-ready.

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

## Known Issues
- `001_core_schema.sql` and `002_core_crud.sql` need to be run manually by the user in the Supabase SQL editor since we are not using a DB migration tool that can automatically run DDL via the JS client.
- The `UploadDialog` performs sequential XMLHttpRequest uploads to accurately track per-file progress over standard Fetch APIs (which lack robust progress tracking).

## Next Steps
- **Begin Phase 5: Map & Export.** Implement geospatial mapping using Leaflet and plotting GPS-tagged sightings, plus CSV/GeoJSON export pipelines.
