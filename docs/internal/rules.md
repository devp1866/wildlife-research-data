# rules.md
## Wildlife Research Data Management Platform — Engineering Rules

> **Purpose:** This file constrains *how* code gets written, regardless of which AI or developer is writing it. If PRD.md is "what/why" and Architecture.md is "the shape," this is "the guardrails." When in doubt, an AI agent should follow this file over its own defaults.

---

## 1. Library Allow-List

Only use these unless a new library is explicitly approved and added here (with a one-line reason in `memory.md`).

**Frontend**
- Next.js, React, Tailwind CSS, ShadCN UI, Recharts, Axios, `date-fns` (dates), `zod` (validation), `react-hook-form`, `react-leaflet` + `leaflet` (map — Leaflet decided over Mapbox GL as of Phase 5, per `Architecture.md` tech stack table), `supercluster` (client-side map marker clustering), `xlsx` (SheetJS, client-side Excel parsing for the document viewer), `papaparse` (client-side CSV parsing)

**Backend**
- Express, `@supabase/supabase-js` (Postgres + Auth only), `@aws-sdk/client-s3` + `@aws-sdk/s3-request-presigner` (object storage), BullMQ, `ioredis`, `zod` (shared validation), `jsonwebtoken` (only if not fully delegated to Supabase Auth), `multer` or equivalent for upload handling, `winston` or `pino` for logging, `exceljs` (streaming `.xlsx` generation for sightings export — approved as of Phase 4.9, use its streaming writer API, not the in-memory workbook API, for large exports)

**ML Service**
- FastAPI, Pydantic, Pillow/OpenCV (image preprocessing), PyTorch (MegaDetector + classifier inference), `python-multipart` (file uploads), `PytorchWildlife` or `ultralytics` (whichever is used to load MDV6-yolov10-e — pick one, don't depend on both) — confirm ARM64 wheels exist for each pinned version if deploying to the Oracle Ampere A1 shape per `Architecture.md` §6.2

**Infrastructure (deployment only, not application code)**
- Docker + Docker Compose — containerizes `apps/web`, `apps/api`, `apps/ml-service`, and Redis on the single deployment VM
- Nginx — reverse proxy, the only process exposed on ports 80/443
- Certbot (Let's Encrypt) — TLS
- Do not also introduce PM2 alongside Docker Compose — pick one process supervisor (Compose's `restart` policy), not both

**Explicitly avoid:**
- A second UI component library alongside ShadCN (no MUI/Chakra mixed in — pick one, we picked ShadCN)
- A second state-management library beyond React's built-ins + Server Components/`fetch` caching, unless a real cross-page state need appears (then: Zustand, not Redux — lighter footprint)
- ORMs heavier than needed — use Supabase client + raw SQL/migrations; don't introduce Prisma/TypeORM unless schema complexity genuinely demands it, and log that decision if it happens
- Any second database (MongoDB, Firebase, etc.) — the whole point of the consolidation was one database. Do not reintroduce one without updating PRD.md, Architecture.md, and memory.md together
- Supabase Storage for object storage — object storage is deliberately AWS S3 (native), not Supabase's storage layer. Supabase is scoped to Postgres + Auth only. See `Architecture.md` §1a for why.
- Training ML models from scratch, or downloading arbitrary pretrained weights from untrusted sources — MegaDetector and the fine-tuned classifier only, sourced from their official releases

---

## 2. Coding Conventions

- **TypeScript** for frontend and backend (Node). No implicit `any`.
- **Naming:** `camelCase` for variables/functions, `PascalCase` for components/types, `kebab-case` for file names except React components (`PascalCase.tsx`)
- **API routes:** REST, plural nouns (`/api/sightings`, `/api/folders`), nested only one level deep (`/api/projects/:id/sightings`, not deeper)
- **Commits:** Conventional Commits style — `feat:`, `fix:`, `refactor:`, `docs:`, `chore:` — this matters because `memory.md` updates should be traceable against commit history
- **No commented-out dead code** left in commits — delete it, git history keeps it

## 3. Error Handling Standards

- **Backend:** every route handler wrapped in try/catch (or async error middleware), errors flow to a single centralized `error.middleware.ts` — no ad-hoc `res.status(500).send(...)` scattered around
- **Error response shape** (consistent across all endpoints):
  ```json
  { "error": { "code": "SIGHTING_NOT_FOUND", "message": "Human-readable message" } }
  ```
- **ML service failures must not break uploads.** If MegaDetector/classifier call fails or times out, the sighting should be marked `status = 'ml_failed'` and remain visible for manual tagging — never lose the upload because ML failed
- **Frontend:** all API calls go through the shared `api-client.ts` wrapper, which handles auth token refresh and normalizes error shape for UI toasts — don't call `fetch`/`axios` directly from components

## 4. Security Boundaries

- Every API route (except `/auth/*`) must run through the auth + RBAC middleware — no exceptions, no "I'll add auth later"
- RBAC checks are **project-scoped**, not just role-name checks — verify the user's role *within the specific project/org* being accessed on every request, not just that they're logged in
- Never trust `project_id`/`org_id` sent from the frontend as the sole scoping mechanism — always cross-check against `project_members` server-side
- On the deployed VM (per `Architecture.md` §6), `apps/ml-service` must not be reachable on any port Nginx exposes publicly — it stays on the Docker internal network only, called by `apps/api`. If you can `curl` the ML service's port from outside the VM, that's a boundary violation, fix it before considering deployment done.
- Secrets (Supabase service key, JWT secret, Redis URL, **AWS access key/secret**) live in `.env`, never committed, never hardcoded — `.env.example` documents required keys with placeholder values only
- The AWS IAM user/role used by the app must be scoped to only the project's S3 bucket (least-privilege) — never use root or overly-broad AWS credentials, even during development
- File uploads: validate MIME type and size server-side before accepting, regardless of what the frontend claims

### 4a. Public deployment hardening (added for Oracle VM deployment, Phase 4.9)

The API being reachable via `/api/*` through Nginx is expected — a
browser-based frontend has to reach it. "Hiding" it isn't real security
since it's visible in every request the frontend itself makes. These are
the measures that actually reduce risk once the app is publicly reachable:

- **Rate limiting at two layers:** Nginx (`limit_req`, stops raw request
  floods before they even reach the app) AND `express-rate-limit` in
  `apps/api` (stops abuse of specific expensive endpoints like login and
  upload, with tighter limits than the general Nginx layer)
- **`helmet` middleware** in `apps/api` — sets secure HTTP headers
  (disables `X-Powered-By`, sets sane CSP/HSTS defaults) with one line
- **CORS locked to the actual deployed domain/IP** — not `*` — so the API
  only accepts browser requests originating from your own frontend, not
  from an arbitrary third-party page
- **`fail2ban` on the VM itself** — bans IPs after repeated failed SSH
  login attempts. SSH (port 22), not the app, is the most commonly
  attacked surface on any public VM
- **Never widen the Oracle Security List beyond 22/80/443** — no reason
  to open 4000, 8000, 6379, or any app-internal port at the cloud firewall
  level, even temporarily for debugging — use `docker compose logs`/`exec`
  instead of opening a port to check something

## 5. Boundaries for AI Agents Working on This Codebase

- **Do not** introduce a new library, database, or major architectural pattern without checking it against this file first. If it's not in the allow-list and seems necessary, stop and flag it rather than silently adding it.
- **Do not** change the database schema without creating a proper migration file — no manual/ad-hoc schema edits.
- **Do not** rewrite or restructure the folder layout in `Architecture.md` without updating that file in the same change.
- **Do not** treat unverified AI species classifications as ground truth in analytics — always respect the `status`/`verified` distinction from `Architecture.md` §3.2.
- **Do not** silently discard "empty" (no-animal-detected) frames — the default is to keep them (`status = 'empty'`), per `Architecture.md` §3.1. Discarding only happens if the user has explicitly set the empty-frame policy to `discard` for that project/upload.
- **Do** update `memory.md` at the end of any meaningful work session — this is not optional, it's how continuity across AI sessions/models works.
- **Do** check `phases.md` before starting work — don't jump ahead to a later phase's tasks while an earlier phase's checklist is incomplete, unless explicitly told to.
- **Do** ask (or flag clearly in `memory.md`) rather than guess when a requirement is genuinely ambiguous — especially around data model changes, since those are expensive to unwind later.
- **Do not** call the FastAPI ML service directly from the frontend — it must always go through the Node API gateway (see Architecture.md §2 service boundary rule).

## 6. Testing Expectations (pragmatic, not exhaustive — this is a semester project)

- Backend: at minimum, test auth middleware and RBAC logic (highest-risk area for data leakage bugs)
- ML service: test the detect → classify pipeline with a handful of known sample images (empty frame, clear animal, ambiguous/low-confidence)
- Frontend: not required to have full test coverage; prioritize manual QA against `phases.md` checklists
- No feature is "done" if it breaks an earlier phase's checklist item — re-check, don't just move forward

## 7. Performance & Scalability Rules (carried over from the architecture decisions)

- Image/video processing must always go through the BullMQ queue — never process ML inference synchronously inside an API request
- Storage access must always go through `storage.service.ts` abstraction — no direct AWS SDK calls scattered through route handlers or components (keeps credentials and bucket logic in one place, and keeps any future storage provider change cheap)
- All core tables must carry `org_id` (directly or via `project_id` join) from day one, even if the MVP only ever has one organization