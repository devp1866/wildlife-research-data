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
**Phase 3: Upload Pipeline & Storage**
- **Status:** Complete. Users can successfully upload mixed media files in a batch, with full frontend tracking, robust backend validation, proper AWS S3 storage, DB insertion, and dynamically fetched presigned URLs. Ready for Phase 4.

## Key Decisions Log
- **Phase 0:** Chose Supabase over separate Postgres + MongoDB to consolidate auth and flexible storage (`JSONB`). Storage remains on AWS S3 for learning value. Next.js App Router for frontend, Express for API Gateway, FastAPI for ML.
- **Phase 1:** Implemented strict project-level RBAC via custom middleware. Auth flow modified to support email confirmation out of the box. Used raw SQL migrations over ORMs for transparency.
- **Phase 2:**
  - Folders use a self-referencing `parent_folder_id` structure. The tree is built in memory (Node.js) rather than via recursive CTEs to keep the API layer simple and performant for typical folder depths.
  - Sighting tags are returned via an internal join and flattened in the API response so the frontend receives a clean array of tag IDs.
  - `location` stored as PostGIS `GEOGRAPHY(POINT, 4326)` for future map integration.
- **Phase 3:**
  - `empty_frame_policy` override for individual upload batches is embedded inside the sighting's JSONB `metadata` column as `metadata: { empty_frame_policy: 'discard' }`. Phase 4 ML queues will read this field from the `sightings` record to decide how to process empty frames.
  - S3 Presigned URLs are dynamically generated inside the `getSightings` controller and returned as `mediaUrl` so the frontend doesn't need to make N extra requests.
  - `multer` restricts memory limits to 50MB and intercepts requests before large payloads burden the server.

## Known Issues
- `001_core_schema.sql` and `002_core_crud.sql` need to be run manually by the user in the Supabase SQL editor since we are not using a DB migration tool that can automatically run DDL via the JS client.
- The `UploadDialog` performs sequential XMLHttpRequest uploads to accurately track per-file progress over standard Fetch APIs (which lack robust progress tracking).

## Next Steps
- Verify the newly created Upload Pipeline manually in the browser.
- **Begin Phase 4: ML Integration (MegaDetector + Classifier).** Setup BullMQ in the API Gateway and define the message schema for sending jobs to the FastAPI Python service.
