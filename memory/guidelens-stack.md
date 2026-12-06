---
name: guidelens-stack
description: "GuideLens AI target tech stack (Firebase required by competition, Next.js + NestJS kept), architecture, API contract, data model, UI screens"
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-06T07:40:14.054Z
---

**Target stack for the FINAL product (decided 2026-12-06):**
- Frontend: **Next.js** (React, TypeScript), mobile-first PWA. Camera via MediaDevices, audio via Web Audio, overlays via Canvas/SVG.
- Backend: **NestJS** (TypeScript) on **Cloud Run**.
- AI: @google/genai — **Gemini Flash** (manual ingestion + structured verification), **Gemini Live API** (voice guidance). Zod validates all AI output (Gemini structured output with schema).
- Data: **Cloud Firestore** · Files: **Cloud Storage for Firebase** (needs Blaze plan) · Auth: **Firebase Authentication** · Hosting: **Firebase App Hosting / Hosting** · Secrets: **Secret Manager**.
- **Firestore, Cloud Storage for Firebase and Firebase Auth are REQUIRED** — the competition asks for Google products. Do not ship the final product on Postgres/SeaweedFS/self-hosted login.
- Monorepo: Turborepo + pnpm, `packages/shared` Zod schemas used by both apps. Tests: Vitest (+ Playwright).
- Optional: MediaPipe. Future: ARCore, Vertex custom vision. Not needed: BigQuery, Document AI, vector DB, microservices.

**Temporary in the baseline (testing only, teammate will replace):** Postgres + TypeORM, SeaweedFS (S3), Docker Compose, email/password + cookie sessions. See [[guidelens-baseline]].

**Architecture:** modular monolith. Browser may connect directly to Gemini Live with a short-lived ephemeral token from the backend; backend stays authoritative for workflow + verification state. Live function calling triggers our own overlays.

**Data model (concepts; names can follow the baseline):** users · sources (uploaded manuals) · workflows = tasks → steps → reference media · sessions = attempts → step submissions · verifications (per-check results, evidence, outcome). Original files in Cloud Storage, metadata in Firestore.

**API capabilities needed:** register source · generate workflow from source · get/edit workflow · publish · start/resume session · get progress · inspect frame · verify step · record manual confirmation · Live token · session report. Exact paths may follow the baseline naming (/api/tasks, /api/attempts…). Manual processing needs status + retries.

**6 UI screens:** Home · Knowledge ingestion · Workflow editor (approve & publish) · Live guidance · Verification & correction · Completion report.

**Overlays:** Level 1 = bounding boxes + arrows + labels on Canvas from Gemini coordinates; refresh/clear when the camera moves. Not real AR tracking.
