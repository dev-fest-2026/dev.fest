# One-day plan • eight working hours

| Time | Owner and deliverable |
| --- | --- |
| 0–1 h | Test designer reproduces the two-frame failure, reviews the existing local stub diff and proposes a test-only repair in isolation. Validator reruns the original assertions. Keep raw baseline separate. |
| 1–2 h | Designer partitions available recordings, labels negatives and freezes thresholds. Researcher reviews prior runs and alternatives. |
| 2–3 h | Validator runs matched baseline replays and counts actual looks. Without footage use synthetic error cases for robustness only, deferring accuracy claims. |
| 3–5 h | Developer addresses one measured failure behind a disabled switch. Target stale spatial cues after motion if observed. |
| 5–7 h | Independent validation compares paired runs, fault injection and regression checks. Analyst diagnoses failures. |
| 7–8 h | Coordinator records accept or reject, rollback, remaining uncertainty and local checkpoint. Defer integration if evidence is insufficient. |
