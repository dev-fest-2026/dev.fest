---
name: guidelens-stack
description: "GuideLens AI tech stack, architecture, API contract, Firestore collections, repo layout"
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-05T14:14:52.817Z
---

**Stack (TypeScript everywhere):** React+Vite+TS, Tailwind+shadcn/ui, MediaDevices (camera), Web Audio, Canvas/SVG overlays · Node+Express+TS backend · @google/genai SDK · Gemini Flash (ingestion/vision) · Gemini Live API (voice+camera) · Zod (validate AI output; Gemini structured output w/ schema) · Firestore · Cloud Storage for Firebase (needs Blaze plan) · Firebase Auth · Firebase Hosting (web) · Cloud Run (API) · Secret Manager · Vitest+Playwright · GitHub. Optional: MediaPipe. Future: ARCore, Vertex custom vision. NOT needed: BigQuery, Document AI, vector DB, microservices.

**Architecture:** modular monolith. Mobile-first web app (PWA later). Browser connects directly to Gemini Live via short-lived ephemeral token from `POST /api/live/token`; backend stays authoritative for workflow + verification state. Live API supports function calling → use it to trigger our own overlays.

**API contract:** POST /api/sources · POST /api/workflows/generate · GET/PATCH /api/workflows/:id · POST /api/workflows/:id/publish · POST /api/sessions · GET /api/sessions/:id · POST /api/sessions/:id/inspect · /verify · /confirm · GET /api/sessions/:id/report · POST /api/live/token. Video processing needs status + retries.

**Firestore collections:** users, sources, workflows (versions/steps/criteria), sessions (current progress), verifications (evidence, outcomes). Files go in Cloud Storage, not Firestore.

**Monorepo:** guidelens-ai/ apps/web (features: knowledge-studio, live-assistant, camera, task-tracker), apps/api (modules: ingestion, workflow, vision, verification, live, sessions; prompts/; Dockerfile), packages/shared (schemas, types — shared Zod schemas, critical), firestore.rules, storage.rules, firebase.json, .env.example.

**6 UI screens:** Home · Knowledge ingestion · Workflow editor (approve & publish) · Live guidance · Verification & correction · Completion report.

**Visual overlay level:** Level 1 (bboxes+arrows+labels on Canvas from Gemini coords) for MVP; refresh/remove when camera moves — don't claim real AR tracking.
