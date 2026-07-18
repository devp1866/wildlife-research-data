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
| Maps | Leaflet or Mapbox GL | GPS sighting plots |
| API Gateway | Node.js + Express | All client traffic goes through here |
| Database | **Supabase (Postgres)** | Single database — see §5 on the MongoDB decision |
| Flexible data | Postgres `JSONB` columns | Replaces the originally-planned MongoDB |
| Auth | Supabase Auth (JWT) + custom RBAC middleware | |
| File/Object Storage | **Native AWS S3** | Camera trap images/videos — deliberately kept separate from Supabase, see §1a |
| Job Queue | BullMQ + Redis | Async ML processing, no blocking uploads |
| ML Service | Python + FastAPI | Internal microservice only, not public-facing |
| ML Models | MegaDetector (detection) + fine-tuned classifier (species ID) | Pretrained, not trained from scratch |

**Why Supabase over separate Postgres + MongoDB:** Consolidates auth and database into one platform, reduces operational surface area for a solo/small-team project, and Postgres `JSONB` covers the flexible-metadata use case MongoDB would have handled. Full reasoning logged in `memory.md`.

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

---

## 4. Database Schema Summary

Full schema lives in migration files (`apps/api/src/db/migrations/`), not duplicated here to avoid drift. Summary of core tables:

- `organizations` — top-level tenant boundary
- `users` — linked to Supabase Auth
- `project_members` — join table: user ↔ project ↔ role (this is where RBAC role actually lives)
- `projects` — belongs to an organization; includes `empty_frame_policy` (`keep` | `discard`, default `keep`)
- `species` — reference table (common name, scientific name, conservation status)
- `sightings` — core data table: project_id, species_id (nullable until classified), folder_id, `s3_object_key`, location (geography point), timestamp, `metadata JSONB`, `status` (`unprocessed | processing | empty | needs_review | auto_tagged | ml_failed | verified`)
- `folders` — self-referencing tree, scoped to a project
- `tags` — scoped to a project
- `sighting_tags` — join table, many-to-many
- `cameras` — physical camera trap devices, location, install date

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

## 6. Deployment Shape (target, not necessarily MVP day one)

- **Frontend:** Vercel (or similar) — Next.js native fit
- **API + Workers:** Any Node host (Railway/Render/etc.) — API and BullMQ workers can be separate processes/services for independent scaling
- **ML Service:** Separate deployable unit (container), scaled independently from the API — this is *why* it's a separate service in the first place
- **Database/Auth:** Supabase managed
- **Object Storage:** AWS S3 bucket (region/bucket configured via `.env`, IAM user scoped to that bucket only — no root credentials)
- **Redis:** Managed Redis instance (Upstash/Redis Cloud) for BullMQ

This separation is intentional: the ML service is the most resource-hungry and the most likely to need independent scaling (or swapping models) without redeploying the whole app.
