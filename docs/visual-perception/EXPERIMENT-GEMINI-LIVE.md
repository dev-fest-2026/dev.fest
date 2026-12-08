# Experiment: Gemini Live as the visual perception engine

Branch `experiment/gemini-live-perception`, from `development` @ 5422ae3 (2026-12-08). Nothing is
merged. The pixel heartbeat, `/observe`, `/verify` and progression are unchanged.

## What was built

| File | Purpose |
|---|---|
| `apps/api/scripts/probe-live.mjs` | Streams recorded clip frames into one Live session in real time (raw WebSocket, no new dependency). Logs function-call reports, latency, tokens, bytes. `--cut N` closes and resumes the session; `--contract` uses the existing `perceptionModelSchema` as the tool |
| `apps/api/src/perception/live/live-report.ts` | `liveToolDeclaration()` (the existing contract as a Live tool), `acceptReport()` (rejects stale-step, late, and schema-invalid reports before `decide()`), `FrameGate` (drop-not-queue frames, at most one unanswered prompt) |
| `.../live-report.spec.ts` | 7 tests |

Frames came from the four replay clips of the CV experiment (`perception-signals-cbde5b`), at 640 px
JPEG q0.7. They were extracted locally and never committed.

## Facts from the docs, checked against measurements

| Topic | Docs | Measured (gemini-3.8-live, this key) |
|---|---|---|
| Models reachable | – | 3.8-live, 4-live, 3.1-flash-live-preview, 2.5 native-audio, robotics-er-2-streaming |
| Frames trigger a reply | No, a text/audio prompt is needed | Confirmed. A `Report now.` text prompt every 3 s was answered at a mean of **0.9–1.2 s** (max 3.0 s) |
| Structured output | No JSON schema. Function calling only | `report_observation` with AUDIO modality works. **Enums are not enforced** (it returned `WAITING`), so Zod is mandatory. The full `perceptionModelSchema` is accepted as `parametersJsonSchema` |
| Unprompted reports | Proactive audio is on | 9–16 extra tool calls per clip (ignored by the probe; `FrameGate` makes them harmless) |
| Session resumption | Handle, connection about 10 min | Close then resume took **0.93–0.96 s**, and context was kept (the step sequence continued correctly) |
| Tokens / bandwidth | – | About 7–19K tokens per 95 s clip at 1 fps (well under 65K TPM). 1.8–3.0 MB per clip at 1 fps; 0.66 MB at 0.33 fps |
| Missed prompts | – | 1–2 per clip in which a prompt got no report (the probe recorded these) |

## Results (ground truth = hand-marked actions of the CV experiment)

**Clip 2 (98.7 s, 7 marked actions: thumb up and down, thumb, index, middle, ring, little):**

| Arm | Actions named correctly | Wrong labels | Latency |
|---|---|---|---|
| Flash Lite snapshot `/observe` (previous experiment) | 2/6 | – | 2.3–9 s |
| Flash snapshot `/observe` (+ motion evidence) | 3/6 (4/5) | – | 2.3–9 s |
| **Live, 1 fps stream** | 5/7 (ring missed: no reports at 66–77 s) | 1 ("little finger" said at 77.8 s, contradicted at 81 s) | 1.2 s |
| **Live, one frame per 3 s, same session** | **6/7** (missed thumb-down) | 0 | 1.2 s |

**Clip 1 (30 s, 4 actions) with a forced reconnect at 15 s:** thumb, index, middle and ring were all
named in order across the reconnect (4/4). Little finger was not separately named.

**Clips 3 and 4 (camera only, no person or hand):** 0 false actions across 61 prompted reports.
The model answered "not visible" with LOW confidence every time. **`cameraMoved` was never set**,
except once on clip 1, so the model does not tell camera motion from object motion. It simply did
not invent an action.

**Contract run (full `perceptionModelSchema`, step 2 context, 7 reports):** boxes returned (coarse,
the whole hand). Criterion states were **wrong in 3/7**: c2 SATISFIED with only the thumb up, VIOLATED
for unfinished work, and "lowered index finger" when it was rising. Per-criterion state is weaker
than action naming.

**Uncertainty:** with no hand in frame, it answered LOW / NOT_VISIBLE correctly, with 1
hallucination: "holding a closed fist" (HIGH) on a stale-frame run where no hand was visible.

## What this shows

1. **The gain comes from the persistent session, not the frame rate.** One frame every 3 s in a
   session named more actions than 1 fps (6/7 vs 5/7) at a third of the bandwidth. The session
   remembers earlier states, so "what changed" works without our text memory.
2. **The model and the architecture are confounded.** 3.8 Live is a different model from 3.5 Flash
   (Lite). The sparse arm isolates frame rate but not model strength. An untested control would be
   3.8 Live answering a fresh session per frame.
3. **Latency is about 3–8× better** (1.1 s vs 2.3–9 s), and there is no daily request cap.
4. **Not reliable enough to judge a step.** Criterion states had a 3/7 error rate and enums were
   not enforced. This confirms the rule: Live may only feed `decide()` (confirmations), never
   `/verify`.
5. **No tracking.** Boxes are coarse, there are no object ids across frames, and camera motion is
   not detected. Semantic continuity ("the same hand, now two fingers") is good. Persistent object
   tracking was not demonstrated. No hybrid tracker is justified by these clips (no
   multiple-object scene was tested).

## Not tested (need new recordings or the web app)

Scenarios 5–8 and 11 with real objects: small movements, occlusion, similar objects, wrong order,
step change in a running session. Also not tested: concurrent sessions per key, the ephemeral-token
flow, a 10-minute run that hits goAway, and client CPU in the browser.

## Recommendation: lightweight hybrid (replace only the observe call)

Keep the pixel heartbeat as the **trigger** (cheap, local, already tuned). Replace the per-snapshot
Flash Lite `/observe` request with **one Live session per attempt**:

- send a frame only when `change.ts` sees a change, or on a periodic tick, at most one per 3 s (`FrameGate`)
- prompt `Report now.`, accept the `report_observation` call through `acceptReport()`, then run the unchanged `decide()`
- `/verify` (Flash), the rule engine and progression stay exactly as they are

Do not stream at 1 fps continuously, and do not use Live for verification or tracking.

## Minimal integration plan (if approved)

1. API: `POST /api/live/token` issues an ephemeral token with a locked config (model, system
   instruction, `liveToolDeclaration()`). `POST /api/attempts/:id/observe-report` runs
   `acceptReport()` then `decide()` and stores nothing.
2. Web: `LiveObserver` behind `NEXT_PUBLIC_OBSERVER=live` (default `heartbeat`). It reuses
   `change.ts`, `schedule.ts`, `voice.ts` and `overlay.ts`. The step generation is bumped on step
   change or check. It reconnects with the resumption handle and falls back to the heartbeat on any
   failure.
3. Before merging: one live run of the finger task plus one physical-object task (scenarios 5–11),
   then compare with the heartbeat on the same recording.
