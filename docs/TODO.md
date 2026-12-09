# GuideLens: open work

> 🚩 Flagged 2026-12-09. Deadline **2026-12-10**. Tick items off here as they are done.
> Architecture: [ARCHITECTURE.md](ARCHITECTURE.md) (development) and
> [ARCHITECTURE-CHANGES.md](ARCHITECTURE-CHANGES.md) (proposed perception changes).

Recommended order: 1 → 2 → 3. Items 5 and 6 only if time remains.

- [ ] **1. 🚩 Firebase Auth, Firestore, Cloud Storage and Cloud Run deploy.** Not started. The
  competition requires these Google products; everything still runs on Postgres, which is for
  development only (ARCHITECTURE.md §2). Biggest risk.
- [ ] **2. Completion report** (the 6th screen). The attempt is marked complete (`completedAt`), but
  there is no report page.
- [ ] **3. Demo task run.** Create the furniture task from its PDF manual, do a real-camera run, and
  measure the false-acceptance rate (correct / incorrect / insufficient evidence).
- [ ] **4. Validate and merge `experiment/combined-perception`** into `development`: one real-camera
  run in live mode (`?observer=live` on the task page), then fold
  [ARCHITECTURE-CHANGES.md](ARCHITECTURE-CHANGES.md) into ARCHITECTURE.md. Merge only with team
  approval.
- [ ] **5. Gemini Live speaking the guidance.** The browser's built-in voice works as the fallback.
- [ ] **6. Spatial visual guidance** (arrows, part highlights, tracked anchors, visual corrections): plan in
  [spatial-guidance/README.md](spatial-guidance/README.md), branch `experiment/spatial-guidance`.
- [ ] **7. Update the status table in ARCHITECTURE.md §12.** It still lists ingestion as "to build";
  it is built.
- [ ] **Phase 2:** video ingestion (deferred).
