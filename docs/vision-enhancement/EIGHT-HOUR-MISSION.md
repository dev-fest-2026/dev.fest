# Eight-hour vision mission • 18 December 2026

## Repository and readiness checkpoint

The clean mission baseline was `44166d7` on `development/vision-enhancement`. The protected `main` points to `dcd11d8`. The nine cited fixes are present as ancestors. They cover causal replay, exact-input offline scoring, camera-cover regressions, stalled and stale overlays, camera-only pan and occlusion, two-anchor and single-anchor identity loss, pixel-identical controls, and the clearer-view hold. A pixel-identical swap without an observable cue is indistinguishable. See [progress](PROGRESS.md) for the original fixture results and [integration map](ARCHITECTURE.md) for ownership.

The app currently uses a 640 px maximum mixed with no upscaling for the primary JPEG at quality 0.75. There is a separate 480 px history capture, optional Live streaming, optical-flow guidance, and a separate 1280 px verification path. The heartbeat sends earlier evidence when available. The offline current-frame evaluator sends one current image and performs the two Gemini stages. It can measure component recognition and state evidence once labels exist. It does not exercise temporal sequencing, camera quality filtering, rendered arrows, or end-to-end speech timing. Local dimensions do not determine the provider's internal media token allocation. [Gemini media-resolution control](https://ai.google.dev/gemini-api/docs/media-resolution)

| Check | Result |
| --- | --- |
| Workspace | Node 24.24.0, pnpm 11.25.0 effective, repository declares pnpm 12.18.0. Frozen, offline lockfile check passed. No version or dependency changes. |
| Builds | NestJS compiled. Next.js production webpack build and its TypeScript check passed. |
| Local services | Isolated PostgreSQL on 5433, existing rehearsal API health 200. Test database had no pending migrations using Windows-compatible explicit `.env.test` loading. |
| Regression baseline | 124 web unit, 121 API unit, and 37 PostgreSQL-backed end-to-end tests passed. Synthetic replay kept the late-look score at 0/2 and the delayed clip's first look at 3.2 s after a first frame at 3.0 s. |
| Provider readiness | The existing local rehearsal budget was configured at 20 with 8 reserved. The historical logs recorded both provider server-class errors and distinct local observation cutoff events. No live provider request was dispatched in preparation. |
| Known diagnostics | The developer-only guidance preview retains its pre-existing React effect lint error. No build-setting changes. No FFmpeg or ffprobe on PATH. |
| Evidence inventory | Historical hand annotation sidecars were present. No matching source clips or Arduino recordings were present in the targeted source and ignored working files. |

## Execution order and owners

Use relative elapsed time and reserve the final hour for regression and handoff. The earlier 24-hour planning ceiling remains historical context. This mission uses a tighter window.

| Window | Owner | Work and exit condition |
| --- | --- | --- |
| 0–0:45 | Coordinator, evaluation design | Confirm protected baseline, rerun builds and gates, review actual model path and freeze E1 functional criteria |
| 0:45–recording arrival | Development with independent review | Prepare matched browser export, timestamp and media manifests, exact-input CLI, failure accounting, and smoke with synthetic inputs. No runtime feature flags are needed for these offline arms |
| Intake, cap 45 min | Independent evaluator | Hash and group footage, verify actual durations/dimensions/PTS, choose decidable events, label objects and states, keep held-out recordings outside development access. Confirm gate definitions before model outputs |
| Next 1–2 h | Evaluator and failure analyst | Run baseline and one paired resolution factor. Compare paired small-component recall and state errors, missed and failed queries, tokens, latency, and bytes. Stop on quota failures or any functional gate breach |
| Until final hour | Coordinator, developer and validator | Select the smallest next factor justified by the errors. Test ROI separately for missed small parts. Choose temporal evidence only for between-look misses, or tracking only for reproducible motion errors. Keep candidate changes isolated |
| Final 1 h | Coordinator and independent validator | Freeze candidate, repeat full regressions and both builds, run suitable held-out footage, report observed deltas, and keep the current working demo if a candidate lacks evidence |

## Candidate decisions

| Candidate | Value and compatibility | Evidence, complexity, time and decision |
| --- | --- | --- |
| E1 current 640 vs native-width still | More source pixels may preserve a small component or orientation. Same current observer and JSON schema. No changes to live capture or verification | First. Low tooling complexity, roughly 1–2 h after labels. Up to four nominal provider requests per paired frame before retry/fallback. Native payload, latency and tokens may increase. Input preparation validated synthetically. Measured recognition awaits recordings |
| Native ROI + full-scene context | Could recover tiny parts when native full-frame misses or costs too much. Coordinate inverse mapping needed | Conditional on E1 failures. Medium, 1–2 h. Use frozen ROI policy, audit crop misses and false detections, compare another single factor. No runtime integration yet |
| Earlier-frame selection | Can capture actions between looks. Existing heartbeat and ordered evidence fields are available | Conditional on timestamped missed actions. Medium, 1–2 h. Pin evidence windows and keep prior images from biasing current verification. Compare event-to-correct-cue, cost and latency separately |
| Current optical flow plus camera compensation | Existing anchors follow image-coordinate motion. Ground-truth tabletop landmarks can distinguish camera-only motion | Conditional on measurable drift or false cue in the clips. Medium, 1–2 h for a fixed-camera and simple 2D control. Check occlusion and stale arrows before introducing BoT-SORT or WebXR |
| YOLOE / YOLO-World or larger tracker | Could improve detection or tracking after an identified gap | Deferred under the deadline. Model/weight availability, prompt support, licensing, cold load, audit of mobile CPU/GPU and unseen manual transfer come first. No new tool installation based on speculation |
| Scheduling and provider recovery | Can reduce missed looks or wasted API requests | Keep frozen during E1. Change only if recorded event latency or the provider failure trace identifies the bottleneck. Preserve the explicit verification reserve and distinguish local budget from remote quota |

## E1 runbook

1. On intake, copy authorized originals to evaluator-controlled storage. Record recording group, scenario, source SHA-256, duration, oriented dimensions and frame times with the [dataset manifest](evaluation/dataset-manifest.example.json). Select independently annotated visible/decidable events and label unclear, omitted, or lookalike controls. Record target size in native pixels, normalized source-grid box, physical state, and whether it is visually verifiable. Keep all derivatives from the same session together.
2. Open [the local frame exporter](../../apps/web/scripts/export-vision-pairs.html) in a current Chromium browser, enter increasing event times, and pick the local clip. Each arm uses the same presented frame, aspect, orientation and JPEG quality. Retain the requested time and measured browser presentation timestamp and review any gap between them. Prefer short clips and selected times. The exporter samples presented frames, so an unsupported codec or skipped frame needs review. All extraction is local. [Presented-frame timestamps](https://developer.mozilla.org/en-US/docs/Web/API/HTMLVideoElement/requestVideoFrameCallback)
3. Copy [the E1 labels template](evaluation/vision-pairs-labels.example.json) into evaluator-controlled storage and fill it with frozen labels tied to exported frame IDs. Run the paired preparer from `apps/api`. This creates an alternate-interleaved set of cases and a source/derivative hash manifest. It checks media completeness, timestamp ordering and the no-upscale rule. Cases with source width 640 px or less are marked as same-resolution controls and excluded from resolution-gain aggregates. Output paths must be private and new.

```powershell
node scripts/prepare-vision-pairs.mjs <export.json> <labels.json> <new-private-output-dir>
```

4. Pin the observation model and existing prompt/sampling settings. For the first exploratory live comparison, use a fresh isolated evaluator process with total cap **20** and verification reserve **8**, leaving **12** observation requests. Start with **two paired frames** (eight nominal requests, four for retries/fallback). Freeze the cases before provider calls and stop on repeated 5xx/429 or after a functional gate failure. Provider quota may differ from this cap. Keep optional observation streaming, verification, earlier frames, and ROI outside E1. A no-credential dry check should record unavailable results with zero provider dispatches. For authorized model runs, load the nonproduction key locally without exposing it and use the same explicit model list throughout.

```powershell
$env:GEMINI_CALL_BUDGET = '20'
$env:GEMINI_VERIFY_RESERVE = '8'
$env:GEMINI_BUDGET_ALREADY_USED = '0'
node --env-file=.env.development.local scripts/eval-vision.mjs --cases <cases.json> --mode observe --save <answers.json> --report <report.json>
node scripts/eval-vision.mjs --cases <cases.json> --mode observe --from <answers.json> --report <offline-report.json>
```

5. Compare matched annotated components using the [scorecard](evaluation/scorecard.md). Primary measure is matched small-object recall on visible, decidable frames. Separately report decoy false positives, wrong or missed state, undecidable inputs, provider failures among all attempts, bytes, model latency, and recorded token totals where available. Keep paired same-frame results and group-level counts. Freeze numerical margins after observing the baseline. Actual request deltas differ from evaluator job counts. The first still comparison cannot measure action recognition between looks, stability, speech latency, or task completion. Use the existing replay and physical backlog for those.
6. Keep labeled observations and holdout media private. No candidate goes into the demo until scoring and regression gates pass. The working demonstration configuration is the existing heartbeat capture and unchanged primary-only verification with stale/ambiguous overlay protection.

## Checkpoint

The paired exporter, manifest preparation and per-case report are implemented. Synthetic checks proved one callback yields both JPEG arms at the same PTS with the current width and native dimensions, selected cases interleave, malformed chronology is rejected, and all unavailable responses remain visible with zero provider dispatches. A Chromium smoke test decoded a 960×540 synthetic WebM and exported three matched 640×360 and 960×540 pairs at 0.5, 1.5 and 2.5 s. That test used a loopback fixture to bypass a stalled automated file chooser, so file-picker and download automation remain unverified. Independent static review checked live resize parity, same-resolution controls and reporting scope. No Arduino accuracy, action-recognition, or real recorded latency results yet. No webcam or pose test, no model calls, no production deployment. Resume at intake when the recordings arrive.
