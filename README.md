# GuideLens AI — DevFest 2026

GuideLens AI is a mobile-first web app (Gemini API, Gemini Live API, Firebase, Google Cloud) that turns expert videos/manuals into step-by-step workflows, then guides and verifies a user performing the task through the camera, in real time.

Built for the Google DevFest Buildathon.

## Project knowledge

The `memory/` folder holds the team's shared design notes — read these before writing code:

- [memory/guidelens-overview.md](memory/guidelens-overview.md) — product goal, 3 modules, 6 components, positioning
- [memory/guidelens-stack.md](memory/guidelens-stack.md) — tech stack, API endpoints, Firestore collections, repo layout, UI screens
- [memory/guidelens-critical-parts.md](memory/guidelens-critical-parts.md) — the 3 pillars, workflow schema, verification engine, proactive/heartbeat loop, metrics, risks
- [memory/guidelens-demos.md](memory/guidelens-demos.md) — the two competition demos (model vehicle + small furniture)

## Status

Design phase complete. Next: build the shared Universal Task Workflow Schema (Zod) in `packages/shared`, then the backend ingestion + verification APIs.
