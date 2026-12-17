# Context • 17 December 2026

One day for measured improvements. Start in development/vision-enhancement. Original checkout on main runs local PostgreSQL, API and web with local uploads. Its uncommitted Gemini fixture correction and untracked database and logs belong there. Keep that checkout independent.

Read [system architecture](../ARCHITECTURE.md), [spatial runs](../spatial-guidance/README.md) and [perception evaluation](../visual-perception/PERCEPTION-EVALUATION.md). Cleanup e90cc07 removed earlier planning. Recover with git show b7acd2a:memory/MEMORY.md and the same syntax for memory/guidelens-critical-parts.md, docs/TODO.md, docs/ARCHITECTURE-CHANGES.md and apps/{api,web}/AGENTS.md individually. Historical Firestore plans and pending-step notes are superseded by Postgres, session cookies and approval-gated progression.

No lab recordings supplied. Keep all media outside Git. Reserve guidelens_vision_baseline_test for tests with memory storage. Before app experiments provision a distinct vision development DB and storage root via ignored local overrides and use separate ports and matching CORS.
