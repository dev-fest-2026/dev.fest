---
name: guidelens-prototype-plan
description: "GuideLens AI prototype build order and deadline — manuals-only phase 1, video ingestion deferred to phase 2"
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-06T04:32:31.956Z
---

**DEADLINE: 2026-12-10.** Prototype must be built rapidly — this overrides scope elsewhere in [[guidelens-overview]]/[[guidelens-critical-parts]] where they conflict.

**Decided build order for knowledge ingestion (Component 01):**
- **Phase 1 (build first, for the prototype):** PDF/manual ingestion ONLY. Manual → structured workflow via Gemini. This is the only ingestion path needed to hit the deadline.
- **Phase 2 (after phase 1 works, add later):** Video ingestion (expert demonstration videos → workflow). Do not build this until phase 1 is solid.

**Why:** Manuals are simpler to parse reliably and get the end-to-end loop (ingest → verify → guide) working fastest under the Dec 10 deadline; video adds extra complexity (timestamps, action recognition) that can wait.

**How to apply:** When prioritizing work before Dec 10, build/demo the PDF manual path (small furniture / organiser demo) first and treat the model-vehicle video demo as stretch/phase 2. Don't let video ingestion work block phase 1 completion.
