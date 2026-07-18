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
**Current Phase:** Phase 1 — Auth & Core Schema
**Status:** In Progress (Code Complete). Awaiting the user to execute the SQL migration script in their Supabase dashboard so we can run the `test-rbac.ts` script.

## Key Decisions Log
- Adopted Next.js (App Router), Express, and FastAPI structure per architecture docs.
- Ensured specific AWS S3 usage and avoided Supabase storage as dictated by the architecture docs.
- Followed the light-first theme instructions from `Design.md`.
- Kept migrations as raw `.sql` files instead of an ORM to follow the library discipline strictly. Enforced `empty_frame_policy` as an ENUM defaulting to `keep`.
- RBAC is STRICTLY project-scoped: `project_members` table serves as the source of truth for all project permissions, and the API middleware specifically queries this table for every protected route.

## Known Issues
- `001_core_schema.sql` needs to be run manually by the user in the Supabase SQL editor since we are not using a DB migration tool that can automatically run DDL via the JS client.

## Next Steps
- User runs `apps/api/src/db/migrations/001_core_schema.sql` in Supabase.
- Run `apps/api/src/test-rbac.ts` to execute Step 3 manual security test.
- Mark Phase 1 as complete and move to Phase 2 (Folder/Tag System).
