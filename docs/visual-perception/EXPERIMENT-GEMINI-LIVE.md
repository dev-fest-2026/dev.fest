# Experiment: Gemini Live as the visual perception engine

Branch `experiment/gemini-live-perception`, from `development` @ 5422ae3. Not merged or pushed.
`/verify`, the rule engine and progression are untouched. How to run it with a camera:
[LIVE-OBSERVER.md](LIVE-OBSERVER.md).

## 1. What is built

```
camera ─► pixel heartbeat (change.ts / schedule.ts, unchanged) ── look ──► observe()   [observer.ts]
   │                                                                          │
   └─ 1 fps stream between looks (NEXT_PUBLIC_LIVE_STREAM_MS) ─┐              │ mode
                                                               ▼              ▼
                     Live session per attempt (browser, ephemeral token)   heartbeat: POST /observe (Flash Lite)
                     "STEP {...}" context per step, frame, "Report now."   live:      Live → POST /live/report
                     ─► report_observation(perceptionModelSchema)          shadow:    /observe answers; Live is only logged
                                                               │
                     POST /attempts/:id/live/report ─► stepId == current? ─► acceptReport (age, Zod)
                                                     ─► guardCriteria ─► decide() (same confirmations) ─► ObservationResult
"Check my step" ─► /verify ─► rule engine ─► progression           (unchanged; Live never approves)
```

| Part | File |
|---|---|
| Token (config locked: model, prompt, tool), step context, report endpoint | `apps/api/src/perception/live/live.controller.ts`, `live.service.ts` |
| Report gate: age + schema, criterion guard | `apps/api/src/perception/live/live-report.ts` |
| Live prompt (the `/observe` rules plus stream rules) | `apps/api/src/perception/prompts.ts` (`LIVE_SYSTEM_INSTRUCTION`) |
| Contracts | `packages/shared/src/live.ts` |
| Browser session: token, setup, resume handle, goAway, one report at a time, frames dropped while down | `apps/web/src/components/live/liveSession.ts` |
| Mode switch, settle, stale drop, fallback, shadow pairing | `apps/web/src/components/live/observer.ts`, `useObserver.ts` |
| Wiring: the heartbeat's `observe` is swapped, plus the optional stream | `apps/web/src/components/live/LiveGuide.tsx` |
| Replay evaluation | `apps/api/scripts/live-eval/` (`gate_sim.py`, `eval-live.mjs`, `eval-observe.mjs`, `score.py`, `summarize-log.mjs`) |

**Stale and old-step answers cannot reach the current step.** There are four layers:

1. The heartbeat drops answers from an old generation (step change, check, stop).
2. The observer refuses to report if the step context it fetched is for another step.
3. The browser drops a report older than `NEXT_PUBLIC_LIVE_MAX_AGE_MS`, and the API refuses one older than `LIVE_MAX_REPORT_AGE_MS`.
4. The API refuses a report whose `stepId` is not the attempt's current step, or one sent while a check is running (409).

**Wrong criterion states.** Schema validation does not catch these. `guardCriteria` downgrades a
SATISFIED whose own evidence negates it (to NOT_VISIBLE). It also treats VIOLATED during ongoing
work as NOT_YET. Both are logged as flags. Everything else relies on `decide()`'s confirmations
(`LIVE_OBSERVE_CONFIRMATIONS`, default 2) and on `/verify`.

## 2. Measured API facts (gemini-3.8-live)

- Function calling works with AUDIO output. The full `perceptionModelSchema` is accepted as `parametersJsonSchema`. **Enums are not enforced** (it returned `WAITING`).
- The ephemeral token flow (v1alpha `BidiGenerateContentConstrained?access_token=`) works: setup, tool call and resumption handle were all verified.
- **Frames alone never trigger a report.** "Report now." is answered in **1.0–1.5 s** (mean per arm).
- **A lone frame sent right before the prompt is often not seen.** Fresh sessions answered from the step text ("closed fist" while five fingers were up): 56/130 states correct. Waiting 1 s and re-sending the frame gave 109/130.
- The model makes 0–32 extra tool calls on its own per 100 s. They are answered and ignored.
- Resumption kept the context; a reconnect took about 0.95 s.
- **Concurrent sessions share the key's 65K tokens per minute.** With 5 sessions in parallel, 7–15 of about 22 prompts per run went unanswered. Run alone, only 1 did.
- Tokens: about 12–18K per 100 s session with gated looks and a 1 fps stream, and 26K on the shaky-camera clip. The baseline `/observe` uses about 2.2K per look.

## 3. Re-evaluation on comparable inputs

**Inputs.** The four replay clips (finger test, camera only, slow camera) were used, with frames at
2 fps. Ground truth was **checked frame by frame** on contact sheets. Every arm used the same step
(one step, criteria c1–c5 = thumb … little raised), the same rules and the same tool. Look times
came from `gate_sim.py`, a Python port of `change.ts` plus `nextLook()` with the Live pacing.
**Baseline** = today's `/observe` path: Flash Lite, one frame per look, the `decide()` memory
chain, at the same gated look times.

> **Correction to round 1.** Round 1 credited "thumb raised" at 6 s on clip 2. The frames show a
> closed fist there; the thumb rises at 18–20 s. On clip 1 every finger was named one step late.
> The round-1 figures (6/7, 5/7) were inflated, and its conclusion ("session memory, not frame rate")
> was mostly a frame-timing artifact. See the fresh-session result above.

**Clip 2: 98.7 s, 5 scored finger actions, judged states outside action windows.** Rows with 2–3
runs are summed. Missed reports are excluded from the accuracy figures.

| Arm | Runs | Actions named | Wrong finger | State acc. | False SATISFIED / 100 | False "looks done" / 100 reports | Latency |
|---|---|---|---|---|---|---|---|
| **Baseline `/observe` Flash Lite, gated** | 1 | 3/5 | 0 | 0.93 | 6.7 | **14.3** | **9.5 s** |
| Live dense 1 fps, prompt every 3 s | 2 | 6/10 | 4 | 0.92 | 3.2 | 4.9 | 1.2 s |
| Live sparse, frame + prompt every 3 s | 2 | 9/10 | 0 | 0.95 | 4.7 | 7.9 | 1.1 s |
| Live gated (pixel heartbeat only) | 2 | 6/10 | 3 | 0.91 | 2.4 | 2.4 | 1.2 s |
| **Live gated + 1 fps stream** | 2 | **8/10** | **0** | **0.99** | **0.6** | 2.3 | 1.3 s |
| Live gated + settle 1 s | 2 | 5/10 | 0 | 0.99 | 0.0 | 0.0 | 1.2 s |
| Live gated + stream + settle | 3 | 5/15 | 0 | 0.96 | 0.5 | 0.0 | 1.1 s |
| Live fresh session per look (no memory) | 2 | 0/10 | 1 | 0.53 | 0.0 | 0.0 | 1.3 s |
| Live fresh + settle 1 s | 1 | 3/5 | 0 | 0.87 | 6.2 | 6.2 | 1.3 s |

**Clip 1 (30 s, 4 actions, 1 run per arm).** The baseline named 2/4 actions, with a false
"looks done" rate of 37.5/100 at 6.5 s latency. Live gated + stream + settle named 4/4, with state
accuracy 1.00 and no false "looks done". Live dense had 50 false SATISFIED per 100: it reported
fingers before any hand was visible, primed by the step text.

**Camera-only clips 3 and 4.** No arm named a false action. Abstention was 0.94–1.00 (no hand
means NOT_VISIBLE). Live sparse had 5 false SATISFIED on clip 3; gated arms had 0–1. The gate
fired 10 of 16 looks on clip 3 as MOVING, so camera motion still costs looks. The model almost
never flags camera motion as such.

**Per action on clip 2.** N = named in `change`; S = criterion caught up within 8 s.

| Arm | thumb | index | middle | ring | little |
|---|---|---|---|---|---|
| Baseline Flash Lite | NS | NS | NS | S | S |
| Live gated, runs 1 and 2 | NS / NS | NS / S | NS / S | S / **–** | NS / NS |
| Live gated + stream, runs 1 and 2 | NS / NS | NS / NS | NS / NS | S / NS | S / NS |
| Live gated + stream + settle, runs 1–3 | NS ×3 | S / NS / S | – / N / S | **– ×3** | **– ×3** |

## 4. What the evidence says

1. **The pixel gate does hide information; more frames help only partly.** The gate left an 11.8 s hole (66.0 → 77.8 s) over the ring-finger action. Gated-only arms caught it in 1 of 4 runs. Across all arms that saw frames every 1–3 s, it was caught in 6 of 11 runs: 4/4 for sparse and gated + stream, but 0/3 for gated + stream + settle and 1/2 for dense. So the missed frames are real, but late-session stickiness (point 2) also costs these actions, and the two cannot be separated on one clip. The stream is on by default because it was the best arm overall; this is not proven.
2. **Session memory is a smaller factor than round 1 claimed, and it cuts both ways.** Most of the "no memory" loss was frames not being seen; settle fixed most of it (0.53 → 0.87). With frames seen, memory still helps: 0.96 vs 0.87 state accuracy, and fewer false SATISFIED. **But long sessions get sticky:** in 3/3 stream + settle runs the ring and little fingers were never updated after about 70 s, and `change` stayed null. This is the largest open problem.
3. **Latency is the one clear and consistent win.** Live answered in 1.0–1.5 s against 6.5–9.5 s for the baseline (during a 503 "high demand" period for Flash Lite).
4. **Safety (false "looks done"):** Live with stream or settle was 0–2.3 per 100 reports; the baseline was 14–38. The baseline's accuracy is otherwise competitive: it caught all 5 states on clip 2.
5. **Model vs architecture:** the fresh-session + settle arm uses the Live model without memory and without a stream. Its state accuracy (0.87) is below the baseline's (0.93). So the Live model is not simply stronger: the stream and session context earn the gains.
6. **Object identity and tracking:** hand boxes are returned but coarse. Finger identity is fragile: the model was off by one finger in round 1 and named 4 wrong fingers in the dense arm. No tracker is justified by this data.
7. **Variance is high** (n = 1–3 runs per arm). Treat differences under about 2 actions as noise.

## 4b. Sticky sessions: rotation tested (2026-12-08, clip 2 = one 98 s step)

| Arm | Runs | Actions named | Ring / little caught | State acc. | False SATISFIED / 100 | False "looks done" / 100 |
|---|---|---|---|---|---|---|
| **Gated + 1 fps stream, one session (the default)** | 4 | **17/20** | **4/4 runs** | **0.99** | **0.3** | **1.2** |
| + reopen every 60 s, last observation carried over | 2 | 6/10 | ring 0/2 | 0.94 | 1.1 | 2.3 |
| + reopen every 30 s | 2 | 7/10 | ring 0/2 | 0.90 | 6.7 | 6.8 |

- **The stickiness of 4.2 came from the settle setting, not from session length.** The default (stream on, settle off) stayed current to the end of the 98 s step in 4/4 runs.
- **Rotation is harmful here.** Every cold start missed the action in progress, and the carried-over text produced false SATISFIED. `NEXT_PUBLIC_LIVE_ROTATE_MS` stays available but defaults to 0.
- **A session per step** (`NEXT_PUBLIC_LIVE_SESSION=step`) is built and unit-tested, but it cannot be measured on single-step clips. It is to be tested on the multi-step real-camera recordings. Expect a cold-start cost at each step start, as with rotation.
- **Long steps:** 98 s is the longest tested. Steps over 2 minutes need the real-camera long-step clip.

## 5. Recommendation

**Lightweight hybrid, validated in shadow mode first.** Use the heartbeat as the trigger, plus a
1 fps stream into one Live session, with every report validated, guarded, and passed through
`decide()`. `/verify` is unchanged. Keep one session per attempt, without rotation. Do not switch
the default observer to Live until real-camera shadow runs and recorded-clip replays confirm the
false-"looks done" advantage on physical objects and steps longer than 2 minutes.

## 6. Limitations and open issues

- **State inertia** (4.2) was tied to settle and is not seen with the default config (4b). It is still unverified for steps longer than about 100 s.
- **Concurrent sessions** share 65K tokens per minute per key: about 3–4 simultaneous users before reports are lost. This matters for any multi-user demo.
- Reference images are not sent into the Live session (text context only).
- In shadow mode the stream is on, so Live and `/observe` see different inputs between looks. That is intended (Live as it would run), but it is not a pure model A/B.
- Replay frames are 2 fps; the browser samples every 0.4 s. The gate simulation has no back-off and no CONFIRM looks.
- Not tested: physical objects, occlusion, similar objects, wrong order, step changes in a running session, goAway after about 10 min, browser CPU, and the integrated app end to end with a signed-in user.
- Flash Lite had 503 "high demand" errors during the baseline run (37 failed requests before retries were added). This inflates its latency.

## 7. Integration plan (if shadow runs confirm)

1. Run the scenarios in [LIVE-OBSERVER.md](LIVE-OBSERVER.md) in shadow mode, then summarise them with `summarize-log.mjs`.
2. If the session is sticky: open a new Live session per step (a small change in `observer.ts`).
3. Switch the default `NEXT_PUBLIC_OBSERVER` to `live`, keeping the automatic fallback to `/observe`.
4. Before multi-user demos, decide on per-user keys or quota.

## Real-camera shadow run and reconnect check (2026-12-08)

- Real camera, one step for over 4 minutes: Live's finger states kept changing after 70 s. Same state
  as `/observe` in 15 of 18 looks. Not checked against a recording.
- Live then went silent about 9 minutes in. Cause found by a 12.5-minute session on recorded frames:
  the connection closes at about 10 minutes (1011), and resuming with the same ephemeral token is
  refused (`new_session_expire_time deadline exceeded`). The client retried that resume forever.
- Fixed: a refused resume now takes a new token (one look lost, back within about 30 s), and a
  dropped session is reopened before the frame is sent. Shadow now asks Live at the same moment as
  `/observe`, and client-side failures are logged as `[live-event]`.
- Not yet re-run with a real camera. Camera movement and occlusion are still unverified.

## Context trimming: 13-minute side-by-side test (2026-12-09)

Real-camera run on the combined branch: Live answers slowed from 1.7 s to 6 s in 7 minutes as the
session grew to 69K tokens; then every report passed the 6 s limit.

Test: clip 2 (finger) looped 8 times (~13 min), gated looks + 1 fps stream, two Live sessions at
**the same time** (same Google service conditions). `eval-live.mjs --loops 8`, scored per loop.

| Per 2 min | Default (API's own trimming) | Trim at 20K tokens to 10K + step text with each report |
|---|---|---|
| Latency | 2.3 → 2.6 → 3.3 → 3.9 → 4.5 → 5.2 → 5.5 s | 1.5–1.7 s throughout |
| Session tokens | 17K → 71K | ~20K flat |
| Reports lost (still pending at next look) | 82 of 176 | 3 of 176 |
| Criterion accuracy (correct / judged), loop 1 | 80/90 | 80/90 |
| Criterion accuracy, loops 2–8 | 75 → 19 of 80–90 (fewer reports) | 79–84 of 85–90, steady |
| Actions named (8 loops × 5) | 22/40 | 29/40 |
| False "all criteria met" | 0 | 5 reports, 4 of them at the loop restart (the clip jumps from five fingers to a fist in one frame) |

- **Cause:** session growth, not Google availability: both sessions ran at once; only the untrimmed
  one slowed.
- **Trimming did not hurt visual reasoning** in this test: accuracy matched in the first loop and
  stayed level after.
- Trimming drops the oldest turns, including the step text sent at the start, so the step text now
  goes with every "Report now." (a few hundred tokens).
- **Adopted:** `LIVE_COMPRESSION_TRIGGER_TOKENS` (API, default 20000; 0 = API default), locked
  into the ephemeral token.
- Fallback checked with a real Live session: 3 too-slow looks answered by `/observe`, then
  `/observe` alone for the pause, then Live answered again.
- Not covered: real objects, a real camera after this change.
