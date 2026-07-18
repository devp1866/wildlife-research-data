# memory.md

## Project Snapshot
The Wildlife Research Data Management Platform is actively being developed. The goal is to build a monorepo system containing a Next.js frontend, an Express API gateway, and a FastAPI ML service. 

## Completed Work Log
- Verified docs exist and read through: `PRD.md`, `Architecture.md`, `Design.md`, `phases.md`, `rules.md`.
- Scaffolded monorepo structure and initial config for packages.
- Scaffolded API application (`apps/api`), basic Express setup with `/health` route, storage/queue service setups.
- Scaffolded ML-service (`apps/ml-service`), basic FastAPI setup with `/health` route.
- Created `.env.example` files and `README.md`.

## Current Phase & Status
**Current Phase:** Phase 0 — Project Scaffolding & Setup
**Status:** In Progress. Next.js scaffolding is running. Awaiting real environment variables for Supabase, S3, and Redis to verify connections.

## Key Decisions Log
- Adopted Next.js (App Router), Express, and FastAPI structure per architecture docs.
- Ensured specific AWS S3 usage and avoided Supabase storage as dictated by the architecture docs.
- Followed the light-first theme instructions from `Design.md`.

## Known Issues
None yet.

## Next Steps
- Finish configuring Next.js (Tailwind + ShadCN) when scaffold completes.
- Boot all apps locally to test.
- Verify connections to Supabase, S3, and BullMQ with provided credentials.
- Mark Phase 0 tasks as complete.
