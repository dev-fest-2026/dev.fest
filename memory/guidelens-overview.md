---
name: guidelens-overview
description: "GuideLens AI — the DevFest (Google) competition product: goal, 3 modules, core loop, positioning"
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-05T14:14:45.882Z
---

GuideLens AI is the team's entry for a Google DevFest Buildathon (as of 2026-12-05). Prefer Google products throughout.

**Core prototype workflow (must demo end-to-end):** Upload knowledge → Generate structured workflow → Guide user → Observe execution → Detect mistakes → Verify progress.

**Positioning:** "knowledge-grounded, closed-loop practical execution system" built on Gemini. NOT plain RAG (no vector DB needed): Gemini extracts a structured workflow → stored in Firestore → current step retrieved during live guidance. Gemini Live is a component, not the product. Object highlighting alone is NOT the innovation (Gemini Live app already does it).

**Differentiators to emphasise:** knowledge ingestion → executable workflow; proactive guidance; structured reference-based verification; corrective feedback; persistent task state.

**3 modules on one shared backend:**
- Knowledge Studio — create procedures from videos/PDFs/text (experts, trainers)
- Live Assistant — camera + voice guidance (consumers, trainees)
- Task Tracker — verification, progress, reports (workers, supervisors)

**6 engineering components:** 1 Knowledge ingestion (MP4/PDF/text; YouTube URL later) · 2 Workflow generation (structured JSON) · 3 Visual perception (objects/actions/state via Gemini, bboxes) · 4 Live guidance (Gemini Live) · 5 Verification engine (central contribution) · 6 Task state FSM (Firestore; baseline uses Postgres temporarily).

Team: 3 devs (Frontend+Live / AI+CV / Backend+GCP). Deadline 2026-12-10 — see [[guidelens-prototype-plan]]. A starter scaffold exists — see [[guidelens-baseline]].

See [[guidelens-stack]], [[guidelens-critical-parts]], [[guidelens-demos]], [[guidelens-baseline]].
