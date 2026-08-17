# Product Requirements Document (PRD)
## Wildlife Research Data Management Platform

**Version:** 1.0
**Status:** Active — source of truth for product scope
**Owner:** Devkumar (Final Year Capstone, 7th Semester)

> **Purpose of this document:** This PRD defines *what* the product is and *why* it exists, independent of which AI model, tool, or developer is implementing it. If an AI agent (Antigravity, Claude, or any other) is picking up this project, this file is the first thing to read. It should never need to be reverse-engineered from code.

---

## 1. Problem Statement

Wildlife researchers and forest departments currently manage field data — camera trap images, GPS logs, species sightings, field notes, research reports — across scattered spreadsheets, local folders, WhatsApp groups, and disconnected tools. This causes:

- Data loss and duplication across researchers/teams
- No standardized way to tag, search, or cross-reference sightings
- Manual, slow species identification from thousands of camera trap images
- No shared view of biodiversity trends across a project or region
- Difficulty collaborating across multiple researchers/organizations on the same dataset

## 2. Vision

A centralized platform where wildlife researchers and forest departments can ingest, organize, analyze, and collaborate on field research data — with AI assistance for the most time-consuming task (sorting through camera trap images) — built on a foundation that can scale from a single college project to real deployment with an actual research group or forest department.

## 3. Target Users

| Persona | Description | Primary Needs |
|---|---|---|
| **Field Researcher** | Individual/small team collecting camera trap + field data | Fast upload, auto-tagging, personal organization |
| **Project Lead / PI** | Manages a research project, multiple researchers | Oversight, verification of AI tags, analytics, reporting |
| **Forest Department Staff** | Institutional user, multiple projects/regions | Multi-project view, exports, compliance reporting |
| **Collaborator/Reviewer** | External researcher invited to a project | Read access, verification/annotation only |

## 4. Goals & Success Metrics

| Goal | Metric |
|---|---|
| Reduce manual sorting effort | % of camera trap images auto-tagged with acceptable confidence |
| Centralize data | All core data types (images, GPS, notes, reports) stored in one system |
| Enable collaboration | Multiple roles/users can work on the same project without data conflict |
| Support real research output | Data exportable in formats usable by external tools (CSV, GeoJSON) |
| Be scalable | Architecture supports multi-tenant use beyond a single college submission |

## 5. Core Features (MVP — must ship for submission)

1. **Auth & Access Control** — sign up/login, role-based access (Admin, Project Lead, Researcher, Viewer)
2. **Project Management** — create/manage research projects, each project is a data boundary
3. **Data Ingestion** — upload camera trap images/videos, GPS tracks, field observation entries
4. **Data Organization (CRM-style)** — folder hierarchy (file-manager style) + multi-tag categorization + sort/filter
5. **AI Species Detection** — MegaDetector-based animal presence detection + species classification with confidence scores. Frames with no animal detected are kept by default (not discarded) — users can optionally set an upload/project policy to auto-discard empty frames if they don't want them
6. **Human Verification Loop** — researchers confirm/correct AI-suggested species tags
7. **Analytics Dashboard** — species counts, sightings over time, per-project summaries
8. **Map View** — GPS-tagged sightings plotted on a map
9. **Data Export** — CSV and GeoJSON export of sightings data

## 6. Phase 2 / Stretch Features (post-MVP, if time allows)

- Population trend analytics (time-series per species, per region)
- Collaboration comments/annotations on individual sightings
- Automated report generation (PDF summary per project)
- Notification system (e.g., rare species detected)
- Public read-only dashboard for a project (for outreach/transparency)
- Sensitive-species coordinate fuzzing/generalization on map display and exports, gated by `species.conservation_status` — a real technique used by platforms like eBird to reduce poaching risk from precise endangered-species location data. Deferred during Phase 5 (mapping) to keep that phase's scope tight; the data needed (`conservation_status`) already exists, so this is cheap to add later
- Automated analysis / AI-generated key insights from uploaded Excel/CSV data (feeding logs, behavioral observation sheets, etc.) — a genuinely good idea, deliberately deferred: it introduces a new LLM API dependency (cost, latency, a new failure surface) at exactly the point the project is moving into hardening and final deployment rather than feature-adding. The prerequisite — a real in-app tabular viewer for CSV/Excel — is being built now (production-polish phase); this sits on top of that as a clean follow-on once the platform itself is stable

## 7. Explicitly Out of Scope

- Training ML models from scratch (use pretrained MegaDetector + fine-tuned classifier only)
- Native mobile app (web-responsive only)
- Offline-first field data collection (assume internet connectivity for uploads)
- Payment/billing systems
- Real-time video stream processing (batch image/video upload only)

## 8. Non-Functional Requirements

- **Scalability:** Multi-tenant by design (`org_id` on core tables) even though MVP may only have one org
- **Security:** All data access scoped by role and project membership; no cross-project data leakage
- **Performance:** Image upload and ML processing must be asynchronous (non-blocking) — see `rules.md` for queue requirements
- **Data integrity:** Human-in-the-loop verification required before AI species tags are treated as "confirmed"
- **Portability:** Object storage access is abstracted behind a single service layer so the underlying provider (native AWS S3) isn't hard-wired throughout the codebase

## 9. Key User Stories

- As a **researcher**, I want to upload a batch of camera trap images and have them automatically screened for animal presence, so I don't have to manually sift through empty frames — but I also want the option to keep empty frames (they're useful for camera-uptime checks and future model training), not have them silently deleted.
- As a **researcher**, I want to organize images into folders by expedition/camera/zone, and also tag them by species or status, so I can find them multiple ways.
- As a **project lead**, I want to see a dashboard of species sightings over time for my project, so I can report on biodiversity trends.
- As a **project lead**, I want to review and correct AI-suggested species tags, so incorrect data doesn't pollute the dataset.
- As a **forest department admin**, I want to export sighting data as GeoJSON, so I can use it in GIS software like QGIS.
- As any user, I want role-based access, so I only see data for projects I'm part of.

## 10. Assumptions & Constraints

- Solo/small-team development within a single college semester (~15 weeks)
- No dedicated GPU infrastructure — ML inference must run on modest hardware (pretrained models, not from-scratch training)
- Internet-connected usage assumed
- Primary reference wildlife context: Indian wildlife species (tiger, leopard, deer, etc.) for classifier fine-tuning examples, but system is not hard-coded to one region

## 11. Glossary

- **Sighting** — a single recorded wildlife observation (image, video, or manual field entry) tied to a species, location, and timestamp
- **Project** — a research effort/expedition; the primary data boundary in the system
- **Org** — an organization (e.g., a forest department or research institute) that may run multiple projects; the multi-tenancy boundary
- **Folder** — a hierarchical container for organizing sightings (file-manager style, one parent at a time)
- **Tag** — a non-hierarchical, many-to-many label applied to a sighting (species, status, custom labels)
- **MegaDetector** — pretrained model used to detect "animal present" in camera trap images before species classification

---
*This PRD should change only when product scope actually changes. If a decision here needs revisiting, log the change and reasoning in `memory.md`, don't silently drift from it.*