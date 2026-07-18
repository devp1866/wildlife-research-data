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

## Current Phase & Status
**Phase 2: Core CRUD + Folder/Tag System**
- **Status:** Complete. The Frontend Explorer is now wired to the live Express APIs. Recursive folders, dynamic tag filters, and manual sighting entries are working end-to-end. Ready for Phase 3.

## Key Decisions Log
- **Phase 0:** Chose Supabase over separate Postgres + MongoDB to consolidate auth and flexible storage (`JSONB`). Storage remains on AWS S3 for learning value. Next.js App Router for frontend, Express for API Gateway, FastAPI for ML.
- **Phase 1:** Implemented strict project-level RBAC via custom middleware. Auth flow modified to support email confirmation out of the box. Used raw SQL migrations over ORMs for transparency.
- **Phase 2:**
  - Folders use a self-referencing `parent_folder_id` structure. The tree is built in memory (Node.js) rather than via recursive CTEs to keep the API layer simple and performant for typical folder depths.
  - Sighting tags are returned via an internal join and flattened in the API response so the frontend receives a clean array of tag IDs.
  - `location` stored as PostGIS `GEOGRAPHY(POINT, 4326)` for future map integration.
- Followed the light-first theme instructions from `Design.md`.
- Kept migrations as raw `.sql` files instead of an ORM to follow the library discipline strictly. Enforced `empty_frame_policy` as an ENUM defaulting to `keep`.
- RBAC is STRICTLY project-scoped: `project_members` table serves as the source of truth for all project permissions, and the API middleware specifically queries this table for every protected route.

## Known Issues
- `001_core_schema.sql` needs to be run manually by the user in the Supabase SQL editor since we are not using a DB migration tool that can automatically run DDL via the JS client.

## Next Steps
- User runs `apps/api/src/db/migrations/001_core_schema.sql` in Supabase.
- Run `apps/api/src/test-rbac.ts` to execute Step 3 manual security test.
- Mark Phase 1 as complete and move to Phase 2 (Folder/Tag System).
