# Context • 17 December 2026

Work on `development/vision-enhancement`. The submitted original checkout is on `main` at `dcd11d8`, with a local Gemini fixture correction and untracked database and logs. The isolated enhancement branch started with documentation checkpoint `af5bf8e`. See the [protected baseline](BASELINE.md) and [current progress](PROGRESS.md) for the distinction between submitted results and later checks.

Read [the system architecture](../ARCHITECTURE.md), [spatial runs](../spatial-guidance/README.md) and [perception evaluation](../visual-perception/PERCEPTION-EVALUATION.md). Recover older memory and planning through `git show b7acd2a:memory/MEMORY.md` and related files listed in [historical notes](research/history.md). Historical Firestore plans and pending-step notes have been superseded by Postgres, session cookies and approval-gated progression.

Local audit detected Windows x64, an Intel Core Ultra 5 225H with 14 logical processors, Intel Graphics, Node 24.24.0 and Git 2.56.0. The current shell did not resolve Python, FFmpeg, ffprobe or NVIDIA tools. No accelerator-backed inference was verified. Start with the existing CPU-compatible harness and confirm actual runtime and device support before selecting optional tooling.

No lab recordings were found in the enhancement worktree. Reserve `guidelens_vision_baseline_test` for baseline tests with memory storage. Before app experiments, provision a different development database and storage root through ignored local overrides. Use separate ports and matching CORS so runs do not alter the main workspace's demo.
