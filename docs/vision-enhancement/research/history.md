# Historical evidence

Start with the [perception evaluation](../../visual-perception/PERCEPTION-EVALUATION.md), [heartbeat evidence](../../visual-perception/HEARTBEAT-EVIDENCE.md), [Live experiment](../../visual-perception/EXPERIMENT-GEMINI-LIVE.md) and [spatial retrospective](../../spatial-guidance/README.md).

Before the submission cleanup at `e90cc07`, the project kept `memory/MEMORY.md`, `memory/guidelens-critical-parts.md`, `docs/TODO.md`, `docs/ARCHITECTURE-CHANGES.md` and app-level `AGENTS.md` files. Read them using `git show b7acd2a:<path>` when needed. Treat their architecture and pending-step plans as historical.

Read `git show 89b35e4:docs/visual-perception/EXPERIMENT-MEDIAPIPE.md` and inspect that tree's `apps/web/src/app/dev/replay`, hand landmarker and motion-evidence evaluator. Camera-only flow underperformed pixel evidence in an earlier experiment. One clip's Flash vs. Flash Lite result is insufficient to select a model. Check model and code licenses before reuse.
