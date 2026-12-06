---
name: guidelens-baseline
description: "Teammate's baseline scaffold (2026-12-06) — THE project base we build on; what to keep, what to replace, what still must be built"
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-06T07:40:22.616Z
---

Teammate (Haritha) pushed a starter scaffold to the repo on 2026-12-06 (commits "update - 1..3"). It is **the base of the project — we build on it** by changing, replacing and adding parts until it becomes the final product. Also consult a reference folder when the team adds one.

**Why:** it gives a working start (auth, editor, camera, uploads), but it was built fast: most AI features are missing and some infrastructure is temporary. **How to apply:** extend the existing code rather than starting over; when it differs from [[guidelens-stack]] or [[guidelens-critical-parts]], change it toward those.

**Keep (fits the final product):**
- Turborepo + pnpm monorepo: `apps/web` (Next.js), `apps/api` (NestJS), `packages/shared` (Zod).
- Task → steps → reference media model; Draft → Published → Archived (= expert approval before publish).
- Attempts + step submissions (= sessions + verifications); resuming an in-progress attempt.
- Camera component (`apps/web/src/components/camera/`): back camera, photo/video, dark/blurry checks, empty `overlay` slot for boxes/arrows.
- Server-side upload checks (real file type, size, resolution, video length) in `packages/shared/src/media-limits.ts`.
- Roles admin / instructor / intern; admin task editor (becomes the expert review/edit screen for AI-generated workflows).
- `aiResult` jsonb column on submissions, reserved for Gemini verification.

**Temporary (teammate will replace for the final product):** Postgres + TypeORM + migrations, SeaweedFS, Docker Compose, email/password cookie sessions → Firestore, Cloud Storage for Firebase, Firebase Auth.

**Must still be developed:**
1. PDF manual upload (only images/videos allowed now) + Gemini manual → workflow generation into the editor.
2. Full step schema: verificationCriteria[{id, type, condition, mandatory}], manualChecks, requiredObjects/tools, commonMistakes, referencePage, dependsOn.
3. Structured verification engine: Gemini Flash per-check PASS/FAIL/UNCERTAIN + evidence, backend rules decide.
4. **Fix progression bug:** `nextStepId()` in `apps/api/src/attempts/attempts.service.ts` treats a *pending* submission as done; a step must advance only when approved/verified.
5. Attempt completion (`completedAt` never set) + completion report.
6. Proactive guidance: heartbeat loop, Gemini Live voice, overlays in the camera slot.
7. Manual confirmations, "request better view" when evidence is unclear.
8. Migration to Firebase services, Cloud Run deploy, metrics (FAR etc.).
Phase 2: video ingestion.
