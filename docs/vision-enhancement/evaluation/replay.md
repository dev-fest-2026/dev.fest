# Replay and recording intake

| Level | Entry point | Evidence |
| --- | --- | --- |
| Unit and integration | Existing Vitest and API e2e suites | Deterministic rules, faults and persisted progression |
| Offline replay and vision benchmark | `apps/web/scripts/replay-heartbeat.replay.ts` for scheduling. `apps/api/scripts/eval-vision.mjs` for separately budgeted model calls and scoring | Scheduling coverage with simulated time and mocked Gemini. Detection and judgment only when the benchmark actually runs inference |
| Application replay | Inspect the `dev/replay` page and export route on the historical perception-signals branch. If needed, evaluate an isolated Chromium fake-camera runner driven by Playwright | Full app login, camera path, overlays, guidance and verification. Browser replay still needs an implementation and footage |

For heartbeat replay, work from `apps/web`. Set `REPLAY_FRAMES` to the frame export, `REPLAY_MARKS` to labeled action intervals and `REPLAY_OUT` to private output. Run `node node_modules/vitest/vitest.mjs run --config scripts/vitest.replay.config.mts scripts/replay-heartbeat.replay.ts`. Record `REPLAY_ANSWER_MS`, `REPLAY_HISTORY` and optional `REPLAY_HEARTBEAT`. Require nonempty frames, strictly ascending timestamps, valid bounds and a nonempty trace. For a delayed recording, the harness withholds evidence until the first presented frame. The harness returns early on missing input. Exports include JPEGs and an input path. Keep them out of Git and evaluator-only when appropriate.

Collect independent runs showing correct, wrong and partial work, decoys or missing parts, camera-only and object-only motion, occlusion/recovery, correction, viewpoint changes and blocked camera. Use [the empty manifest template](dataset-manifest.example.json) for documenting the real split privately. Each group needs an opaque ID, split and scenario tags. Each asset needs a private media reference, content hash, native dimensions, nominal rate and a presentation timestamp map. Keep annotation version and asset digest with boxes or points, visibility, stable identity, action intervals, correct result and evidence eligibility. Keep all related takes of the same performance together.

Replay online in order and supply only frames available at the simulated time. Map labels and coordinates through any scale, crop or rotation. Record timestamp mapping for constant-rate conversions. Treat fake-camera conversion as a functional smoke test until playback and source timestamps agree. Reset per-run state and validate output before scoring. Use existing truth files as development examples. See [scorecard](scorecard.md) and [tool references](../research/shortlist.md).

The [eight-hour mission](../EIGHT-HOUR-MISSION.md#e1-runbook) gives the paired current/native exporter, private label template, and bounded model comparison commands.
