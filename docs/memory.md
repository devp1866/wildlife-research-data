# memory.md

### Project Snapshot
Camera Management UI is now complete. Phase 5 (Map & GIS) and Phase 6 partial (Camera Registration + Demo Data infrastructure) are both done.

## Completed Work Log
- Built `/login` and `/register` pages in Next.js using ShadCN UI components.
- Auth middleware (JWT), RBAC middleware (project-scoped roles), error middleware (centralized).
- Core schema migrations 001–005: organizations, users, projects, cameras, folders, tags, sightings, documents.
- Phase 2: folder tree, sighting grid, tags in `explorer/page.tsx`.
- Phase 3: S3 upload pipeline (`storage.service.ts`), `UploadDialog` with per-file XHR progress, ML queue via BullMQ.
- Phase 4: MegaDetector V6 → classifier pipeline, Review queue UI, Phase 4.9 Document Management + Excel export.
- **Phase 5 (Map & GIS — complete):**
  - Migration `005_phase5_map.sql`: `location_source` enum, GIST indexes on `sightings.location` + `cameras.location`.
  - `map.controller.ts`: viewport-scoped sighting fetch, popup detail, GeoJSON export.
  - Map page (`/map`): Leaflet + OSM, Supercluster clustering, status-color markers, popup with camera name + demo badge, filter bar, Realtime refetch, manual location picker.
- **Camera Management (Phase 6 partial — complete):**
  - Migration `006_camera_is_demo.sql`: `is_demo BOOLEAN NOT NULL DEFAULT false` on `cameras`. Labeling only — does not change any existing query's results unless explicitly filtered. A sighting's demo status is derived through its camera's `is_demo` (single source of truth per Architecture.md §4).
  - Expanded `cameras.controller.ts`: full CRUD (getCameras, createCamera, updateCamera, deleteCamera). **Server-side coordinate validation** (lat: -90–90, lng: -180–180) on create and update. Project-scope enforcement on every write (cross-project tampering rejected via double-scoped Supabase query).
  - Added `PATCH /cameras/:cameraId` and `DELETE /cameras/:cameraId` routes (admin/project_lead only).
  - **Wired `camera_id` into `uploadMedia`** — previously missing. Now reads `camera_id` from FormData, fetches camera location server-side (scoped to same project), and writes `location_source = 'camera'` on the sighting at insert time. This is Path 1 of the camera-linked upload flow per Architecture.md §3.6.
  - Map popup (`getMapSightingDetail`): now joins `cameras(name, location, is_demo)` — popup shows camera name and demo badge.
  - Frontend `lib/api.ts`: `Camera` interface, `fetchCameras`, `createCamera`, `updateCamera`, `deleteCamera`.
  - Shared `components/location-picker.tsx` + `components/location-picker-inner.tsx` — reusable click-to-pick Leaflet map component. Used by both Camera Management page and available for Map view.
  - `/cameras` page: card grid, create/edit dialog with embedded LocationPicker + is_demo checkbox, delete with AlertDialog confirmation.
  - Sidebar: "Cameras" nav entry added after "Map".
  - `UploadDialog`: camera selector added — loads project cameras on open, passes `camera_id` in FormData for every file in the batch. Shows demo badge warning when a demo camera is selected.
  - `is_demo` badge visible in: Camera list page, map popup detail panel, upload dialog camera selector.
  - Installed ShadCN `alert-dialog` component (no new external libraries — ShadCN is on the rules.md allow-list).
- **Map Cluster UX & Race Condition (Phase 6 root-cause fix):** 
  - The previous implementation for cluster lists incorrectly opened new tabs to Explorer instead of natively showing the modal.
  - Sighting Detail Modal suffered from a race condition where fast switching between sightings caused a slow image fetch to resolve *after* the new text data rendered, leaving a stale image. 
  - **Fix:** Implemented `SightingSelectionContext` in `apps/web/contexts/SightingSelectionContext.tsx` to centralize all detail-view requests (from clusters, map markers, and Explorer). It atomically tracks fetches, discards responses that resolve after the user has moved on, and synchronously resets the image to a loading state to prevent the stale image bug. Added in-modal next/prev navigation for cluster browsing.

## Current Phase & Status
**Phase 7 (Multi-User Collaboration & Concurrency Safety)**
- **Status:** Pending start.
- **Pending user action:** Verify the centralized Sighting Selection fix, then move to Phase 7.

## Key Decisions Log
- **Phase 0–4:** see previous entries.
- **Phase 5:** PostGIS bbox `&&` operator + GIST index; Realtime refetch over marker patching; `InitialBboxCapture` hook replacing removed `whenCreated` API.
- **Phase 6 Camera Management:**
  - Camera Management UI was a genuinely missing feature (not a demo-only hack). The `cameras` table and basic routes existed from Phase 2, but there was no UI and no CRUD beyond GET/POST.
  - Coordinate validation is server-side (not just client-side validation) — invalid ranges return 400 before any DB write.
  - `is_demo` is on `cameras` only (not duplicated onto `sightings`) — a sighting's demo status is always derived through its camera. This is the single-source-of-truth pattern per Architecture.md §4.
  - `deleteCamera` preserves sighting history: `camera_id` goes NULL (FK ON DELETE SET NULL from 002_core_crud.sql), `location_source` stays as-is (reflects how location was resolved at write-time — historical accuracy).
  - LocationPicker extracted as a shared component (`components/location-picker.tsx`) so the camera page and map view share the same pick UX.
  - Demo cameras and their sightings are cascade-safely deletable before any real deployment — delete the camera, sightings' `camera_id` goes NULL, `location_source` remains as a historical record.
  - **Sighting Selection Centralization:** Created `useSightingSelection()` in `apps/web/contexts/SightingSelectionContext.tsx`. Any future entry point that opens the `SightingDetailModal` MUST use this hook instead of managing its own state, to prevent re-introducing the race condition that causes stale images.

## Known Issues
- `001_core_schema.sql`, `002_core_crud.sql`, `003_phase4_ml.sql`, `004_documents.sql`, `005_phase5_map.sql`, and **`006_camera_is_demo.sql`** must all be run manually in Supabase SQL Editor.
- UploadDialog uses sequential XHR uploads for accurate per-file progress tracking.
- LocationPicker inner component uses a window-scoped `__leafletMap` ref as a workaround for passing the Leaflet map instance between sibling components without React context — this is isolated to the picker and doesn't affect production correctness.

## Next Steps
- **Start Phase 7:** Implement multi-user collaboration and concurrency safety (optimistic locking, invite flow) as detailed in `phases.md`.
