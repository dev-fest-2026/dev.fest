# Decisions • 17 December 2026

- Use the submitted merge in a fresh worktree. A dirty checkout would mix the stub repair into the baseline. Preserve the original running demo.
- Retain heartbeat as the source fallback. observer.ts resolves a valid observer query override, then NEXT_PUBLIC_OBSERVER, then heartbeat. Architecture §12 describes Live. Capture the actual mode for each run before attributing results.
- Keep origin/claude/perception-signals-cbde5b at 89b35e4 as evidence. Its 17 unique commits include MediaPipe, flow and replay work. Inspect by git show or isolated checkout. No wholesale import.
- Preserve the tracked root AGENTS.md as the discovery point on this branch. Avoid duplicate app instructions. No new model or infrastructure selected.
