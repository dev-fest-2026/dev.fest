---
name: guidelens-ingestion
description: Knowledge ingestion module — where its full spec docs live and the team decisions that OVERRIDE those docs
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-06T12:35:34.242Z
---

**Spec docs (read before working on ingestion):** `docs/knowledge-ingestion/01-system-story.md` (what/why: components, contract, storage, validation gate, retrieval, rules) and `docs/knowledge-ingestion/02-action-guide.md` (how: build order A1–A10, API contracts, prompt contract, acceptance tests). Added 2026-12-06. Also see `docs/ARCHITECTURE.md`.

**Overrides — where our decisions beat the docs** (the docs don't know these):
- **Manuals (PDF) first; video is Phase 2** (docs say build both). Deadline 2026-12-10, see [[guidelens-prototype-plan]].
- **Stack:** NestJS + Next.js + pnpm/Turborepo, not Express/multer/Vite/npm. Final data/files/auth = Firestore + Cloud Storage + Firebase Auth; baseline Postgres is temporary, so keep ingestion logic storage-agnostic. See [[guidelens-stack]], [[guidelens-baseline]].
- **Route names** may follow the baseline (/api/tasks, /api/media) instead of /api/sources, /api/workflows.
- **Versioning (MVP):** snapshot the steps on publish and pin each attempt to that snapshot ID; full immutable version history later.
- **Status mapping:** source processing status (UPLOADED/PROCESSING/FAILED) is separate; task draft = NEEDS_REVIEW, published = APPROVED.
- **Checks:** one `checks[]` list with `method` VISUAL | MANUAL (replaces the separate manualChecks list in [[guidelens-critical-parts]]); type list adds `attachment`.
- **Evidence:** render cited PDF pages to images with Poppler `pdftoppm` (no cropping for MVP); never invent reference images.
- **Schema:** agree the ingestion schema once, then freeze it.
- **Limits:** Cloud Run caps requests at 32 MiB, so baseline's 100 MB video limit must drop (~25 MB) before deploy (Phase 2).

**Why:** the docs were written for a 5-day, Express/Firebase-first, video+PDF plan; ours is 4 days, baseline-based, manuals first. **How to apply:** follow the docs for detail, these overrides where they conflict.
