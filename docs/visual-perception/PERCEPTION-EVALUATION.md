# Perception evaluation: evidence-driven improvements (2026-12-08)

Branch `claude/perception-eval-progressive`, cut from 12f58f5 ([HEARTBEAT-EVIDENCE.md](HEARTBEAT-EVIDENCE.md)). This work does not use Gemini Live. Boundaries held throughout:
- pixels say *something may have changed*;
- memory is *evidence*;
- Gemini *interprets*;
- `/observe` and `/verify` stay separate;
- history never approves anything.

**Test labels used below:**
- **[replay]** frames of a real recorded clip run through the real `Heartbeat` on a simulated clock;
- **[mocked-timing]** answers mocked at 3 s;
- **[pairs]** change-detector scores on real frame pairs;
- **[real-Gemini]** `gemini-3.5-flash-lite`, temperature 0, real `decide()`.

No real-app run was made in this pass.

**Clips** (all recorded webcam, step context fixed to step 2, "raise the index finger"):

| Clip | Content | Length | Marked actions |
|---|---|---|---|
| 1 | finger sequence, short | 30 s | 4 |
| 2 | finger sequence | 98.8 s | 7 |
| 3 | fast camera pans, no action | – | 0 |
| 4 | slow hand-held camera drift, no action | – | 0 |

Truth for clips 1 and 2 is in `clip{1,2}-step2-truth.json`, read from the frames.

## 1. Current system (as found)

| Part | Code | What it does |
|---|---|---|
| Sampling | `heartbeat.ts` | 64×48 grey thumbnail every 400 ms; single-flight looks |
| Movement | `change.ts` `motion`, `localMotion` | mean grey change > 8, or share of strongly changed pixels |
| New state | `change.ts` `changedShare` | best shift ±3 px, brightness evened, pixel change > 30 |
| Schedule | `schedule.ts` | CHANGE / CONFIRM / PERIODIC / MOVING / MANUAL; 5 s gap from request start, 2 s after an action ends |
| Evidence | `evidence.ts` + `previousFrames` | ≤ 4 earlier JPEGs sent with a look (12f58f5) |
| Interpretation | `analyse.ts`, prompt observe-v3, `decide.ts` | JSON schema → phase, confirmation streaks, mistakes need 2 looks |

### Docs vs code (doc drift, not fixed here)

| Doc says | Code does |
|---|---|
| ARCH §6.3: tick every ~3 s | sample every 400 ms; look gap 5 s (2 s priority) |
| ARCH: no previous image is sent | `previousFrames` (≤ 4) behind `NEXT_PUBLIC_OBSERVE_HISTORY` |
| ARCH: unusable frame → spoken "need a clearer view" | on-screen hint only |
| ARCH §7.8: schema-invalid → UNCERTAIN | one repair attempt, then 502 and back-off |
| ARCH §7.8: rate limit → 6 s back-off | budget 429 stops the session; Gemini 429/5xx → 502, back-off 6/12/15 s |
| ARCH §11: observe ≈ 1–3 s, ≤ 20 looks/min | median ≈ 4–10 s on Flash Lite (503 retries included); ≤ 12/min plus priority looks |
| ARCH: Gemini Flash observes | default is `gemini-3.5-flash-lite` |
| notes: function-call heartbeat decisions | JSON schema + `decide()` |
| "pauses while the user speaks" | pauses while its *own* TTS speaks |

## 2. The two suggestions

### A: rolling visual memory (2–4 fps, 10–15 s ring, send 3–5 frames)

| Question | Answer |
|---|---|
| Problem it targets | an action done between two looks is seen only as its end state |
| Root cause | single-flight looks with a 5 s gap, so the model never sees the motion |
| Already solved? | **Mostly.** 12f58f5 already sends ≤ 4 earlier frames. What remained was *which* frames: motion-event capture starved (I3 below) |
| Failure cases | fixed-rate frames are mostly duplicates of a still scene or blurred mid-motion. More frames raise tokens linearly and give more room for past/current confusion (seen, §5) |
| Conflicts | a second buffer next to the evidence buffer would mean two sources of truth |
| UX value | better state after an action (premature fingers); naming the action stays weak on Flash Lite |
| Simpler alternative | **keep the existing buffer, change its capture policy** to change-driven keyframes (I3) |
| Metric | state accuracy, missed mistakes, prompt tokens |

A 3 fps ring of 480 px JPEGs costs about 7 ms per encode (p50 measured in the browser), about 2% of one core, plus about 670 KB held. Change-driven capture encodes only when the picture shows something new: 8–15 keyframes per clip.

**Verdict:** the idea is retained; the fixed-rate ring is rejected.

### B: 6×8 regional pixel-change grid (supporting evidence only)

| Question | Answer |
|---|---|
| Problem it targets | telling a local action from camera movement, so looks aren't wasted |
| Root cause | whole-frame change can't tell *where* change happened |
| Already solved? | partly. The best-shift search absorbs small camera drift; I2 absorbs sub-pixel residual |
| Failure cases | local change ≠ object moved (a shadow, a hand passing over); global change ≠ camera moved (a large part, a hand filling the view) |
| Conflicts | using it to *suppress* looks breaks "never suppress observations" |
| Metric | separation of active-region counts between action looks and camera-only looks |

Measured at the looks of the replay [pairs]:
- action looks: 3–24 active regions of 48;
- clip 3 camera looks: 30–47;
- clip 4 camera looks: 5–42 (6 of 18 fall inside the action range);
- "no action" looks on clip 2: 2–13.

The margin is 24 vs 25 at best, and fails on slow drift.

**Verdict:** rejected for scheduling and for the prompt. It is kept as an offline analysis tool (`apps/web/scripts/signals.replay.ts`). Sending the grid to Gemini adds no information the frames don't already carry.

## 3. Priorities

| Priority | Problem | Evidence | Outcome |
|---|---|---|---|
| **High** | H1. `moving` stuck under hand tremor, so no looks | clip 1: 2 looks in 30 s | I1 |
| **High** | H2. false "new state" from sub-pixel drift, so wasted looks | clip 2: plain test flags 44/46 no-action pairs | I2 |
| **High** | H3. evidence starvation (motion-event capture missed slow actions) | clip 2: 5 keyframes for 7 actions | I3 |
| **High** | H4. "nothing changed" strings shown as an action | real outputs: "null", "Nothing changed since …" | I4 |
| High (open) | H5. missed premature mistakes; past/current confusion with history | §5 | I5 tried, rejected |
| Medium | observe model (Flash vs Flash Lite) for naming actions | Flash Lite names 1–4 of 10 | investigate |
| Medium | camera-only scenes still cost looks | clips 3/4 | accepted (see limits) |
| Medium | observe latency 4–10 s | real-Gemini | not addressed |
| Low | doc drift | §1 | listed only |

**Rejected or deferred:**
- B grid for scheduling (§2);
- fixed-rate JPEG ring (§2);
- optical flow / MediaPipe / OpenCV (out of scope, see CV-experiment decision);
- per-clip threshold tuning (overfits one clip);
- physical-object clips (none recorded: untested gap).

## 4. Improvements

Each improvement below has one commit and a pre-set criterion.

### I1: local-motion threshold of its own, 3% (b44669a)

- **Problem.** `localMotion` shared the 0.5% change threshold, and hand tremor exceeds it, so `moving` never cleared and no CHANGE look fired.
- **Baseline [replay].** Clip 1: 2 looks, 1/4 actions covered.
- **Hypothesis / criterion.** A motion threshold above tremor p99 restores looks on clip 1 without more wasted looks on clip 2.
- **Measurement [pairs].** Tremor `localMotion`, consecutive samples:
  - clip 1: p50 0.46%, p99 2.24%, max 5.3%;
  - clip 2: p99 2.0%.
  
  A finger-sized movement (5×20 px) is about 3.3%, so 3% sits above tremor p99 and below a finger.
- **Result [replay].**
  - Clip 1: 5 looks, 3/4 covered.
  - Clip 2: 18 looks, 7/7 covered, wasted 10 → 9.
- **Decision.** Retain. Solves the root cause: tremor is no longer movement. A residual risk remains for very slow single-finger movement, which is caught by the PERIODIC look.

### I2: sub-pixel-tolerant change test, 3×3 neighbourhood, threshold 0.25% (38fbfd4)

- **Problem.** After the best whole-pixel shift, a hand-held camera leaves edge residual of 0.5–12%, so still scenes counted as "new state".
- **Baseline [pairs].** Clip 2 still pairs 5 s apart, plain test > 0.5%: action pairs 14/14, no-action pairs flagged 44/46.
- **Criterion.** Catch every action pair on clip 2 and on the held-out clip 1, and flag at most 25% of no-action pairs.
- **Result [pairs].**
  - Tolerant test > 0.25%: clip 2 actions 14/14, no-action flagged **8/46**.
  - Clip 1 (held out): 4/4.
  - Clip 3 pans: 15–22% (correctly seen as change).
  - Clip 4 slow drift: residual about 10× lower (5–12% → 0.3–0.8%), but 63/98 pairs are still above 0.25%.
- **Result [replay, mocked-timing].** Clip 2: wasted looks 9 → **4**, 7/7 covered.
- **Cost.** 1.29 ms per call vs 0.55 ms for the plain test. It runs only when the plain test fires.
- **Decision.** Retain. Solves the root cause for tremor and sub-pixel drift. It only partially mitigates real camera drift (clip 4): parallax isn't a shift, and a pixel test can't remove it.

### I3: change-driven evidence keyframes (a42c1c8)

- **Problem.** Keyframes were captured on motion events. With I1 (fewer motion events), the buffer starved: clip 2 got 5 keyframes for 7 actions.
- **Criterion.** At least one keyframe per covered action, at most 4 per look, real-Gemini state accuracy not below the i2 buffer.
- **Change.** A frame is kept when it differs (same tolerant test) from the last kept frame or the last look's frame, at most every 0.8 s. When full, the frame most like its predecessor is dropped. Frames like the current one are not sent. The buffer is cleared on step change, check and camera open.
- **Result [replay].**
  - Keyframes: clip 2 5 → 15, clip 1 7 → 8.
  - Looks are unchanged from I2.
  - Encode cost: 7 ms p50 / 9.3 ms p90 at 18–20 KB each (≤ 4 per look, ≤ 80 KB per request).
- **Result [real-Gemini].** 14 judged looks, clips 2 + 1:

| | B, i2 buffer | B, i3 buffer |
|---|---|---|
| State correct | 9/14 | **12/14** |
| Missed mistakes | 4 | 1 |
| False mistakes | 0 | 0 |
| Earlier frames sent | 11 | 23 |

- **Decision.** Retain. This is suggestion A done inside the existing buffer. It solves the evidence-selection root cause.

### I4: `decide()` drops "null" / "Nothing changed since …" as actions (ea90332)

- **Problem.** Flash Lite writes "no change" as text, which was shown to the user as an action.
- **Change.** The `NO_CHANGE` pattern is extended; the spec covers the real outputs.
- **Decision.** Retain. Solves the root cause for the observed strings. A new phrasing would need adding.

### I5: current frame first, earlier frames after (rejected; code reverted)

- **Problem.** History once made the model describe the *past* frame as the present: clip 2 at 56.4 s, B said READY ("Index finger extended") while A was right.
- **Criterion (set before running).** Retain only if current-first reaches ≥ 12/14 state with no more missed mistakes than single-frame, 0 false mistakes, *and* beats history-first.
- **Result [real-Gemini].** 12/14 state, 1 missed, 0 false; actions named 1/10 (vs 2/10). This is equal to history-first, not better.
- **Decision.** Reject. Not committed; `analyse.ts` is unchanged.

## 5. Combined test (final config: I1–I4, history on)

**[replay, mocked-timing 3 s answers]** "old" = controller before 12f58f5; "base" = 12f58f5.

| Clip | Version | Looks | Useful | Wasted | Actions covered | Mid-action looks | Median gap | Action end → look |
|---|---|---|---|---|---|---|---|---|
| 1 | old | 3 | 2 | 0 | 2/4 | 2 | 8 s | 4.5 s |
| 1 | base | 2 | 1 | 0 | 1/4 | 1 | 3.6 s | 1.7 s |
| 1 | **final** | 5 | 3 | 0 | **3/4** | 2 | 3.6 s | 2.1 s |
| 2 | old | 12 | 6 | 1 | 6/7 | 5 | 8 s | 6.9 s |
| 2 | base | 18 | 7 | 10 | 7/7 | 1 | 4.4 s | 1.5 s |
| 2 | **final** | 14 | 7 | **4** | 7/7 | 4 | 5.2 s | 1.8 s |
| 3 (camera only) | old / final | 7 / 8 | 0 | 7 / 8 | – | – | – | – |
| 4 (camera only) | old / final | 12 / 16 | 0 | 12 / 16 | – | – | – | – |

**[real-Gemini]** History on vs off, same looks (final replay), 14 judged looks (11 on clip 2, 3 on clip 1), two repeats at temperature 0:

| | A: single frame, run 1 | A, run 2 | B: + keyframes, run 1 | B, run 2 |
|---|---|---|---|---|
| State correct | 11/14 | 13/14 | 12/14 | 12/14 |
| Missed mistakes | 2 | 1 | 1 | 1 |
| False mistakes | 0 | 0 | 0 | 0 |
| Action named (after an action ended) | 1/10 | 4/10 | 2/10 | 2/10 |
| Median prompt tokens | ≈ 1,960 | ≈ 1,960 | ≈ 3,045 (+55%) | ≈ 3,045 |
| Median latency | 4–6 s | 4–6 s | 3.5–10 s | 3.5–10 s |

Notes:
- Clip 1 (premature fingers): B 3/3 in both runs, A 1/3 and 2/3.
- Clip 2: A 10–11/11, B 9/11.
- The earlier 18-look eval ([HEARTBEAT-EVIDENCE.md](HEARTBEAT-EVIDENCE.md)) had B 14/15 vs A 10/15.

**Reading:**
- History is not a clear win. A varies 11–13/14 between identical runs, and B sits inside that range.
- History helps where the end frame is ambiguous: premature fingers on clip 1, and missed mistakes are never higher.
- It costs +55% prompt tokens and produced one past/current confusion on clip 2.
- No arm produced a false mistake. History never produced a false approval to verify; `/verify` stays the only approval.

## 6. Refined architecture

```
camera ─400 ms─► thumbnail ─► motion / localMotion(3%) ──► moving? ─┐
                         └──► tolerantChangedShare(0.25%) ─► new state? ─► schedule ─► look
                         └──► evidence: keep a keyframe when the picture is new (≤4, ≥0.8 s apart)
look = current frame + ≤4 keyframes ─► /observe (Gemini interprets) ─► decide() (streaks; never approves)
"Check my step" ─► /verify (formal, separate; history not used)
```

The pixel layer only decides *when* to look and *which* frames are evidence. It never decides *what* happened and never suppresses a look: PERIODIC and MOVING still fire.

## 7. Failed approaches and limits

**Failed:**
- seeking a MediaRecorder webm (same frame each time);
- rVFC capture (too few frames);
- a synthetic sub-pixel test (unrealistic hard edges; replaced by real pairs);
- `localMotion` at 0.5% (tremor);
- motion-event keyframes (starved);
- the grid as a trigger;
- current-first ordering.

**Limits:**
- Two action clips, both finger sequences, with the step context fixed to step 2. No physical-object (furniture, model) clips.
- Two real-Gemini runs; their variance is as large as the history effect.
- Flash Lite only: Flash (20/day) was not re-run.
- No real-app session with a live camera in this pass.
- Camera-only scenes (clips 3/4) still cost looks by design: change is real and the model must judge it.

## 8. Recommendation

| Item | Verdict | Root cause / mitigation / trade-off |
|---|---|---|
| I1 motion threshold 3% | **Retain** | solves root cause (tremor ≠ movement) |
| I2 tolerant change test 0.25% | **Retain** | solves sub-pixel drift; partial for real camera drift |
| I3 change-driven keyframes | **Retain** | solves evidence selection (suggestion A, in the existing buffer) |
| I4 no-change strings | **Retain** | solves root cause for observed outputs |
| History on by default | **Retain, investigate** | trade-off: +55% tokens for fewer missed premature mistakes; within run-to-run noise on clip 2 |
| I5 current-first | **Reject** | no gain over history-first |
| B grid | **Reject** (analysis tool only) | can't separate local from camera change reliably |
| Fixed-rate ring | **Reject** | duplicates and cost; I3 covers the need |

**Investigate next:**
1. Flash vs Flash Lite for observe, paced for 20/day: action naming is the weakest metric.
2. One physical-object clip with truth.
3. A real-app session to confirm the replay timings.

## Reproduce

Frames, replay and eval steps are as in [HEARTBEAT-EVIDENCE.md](HEARTBEAT-EVIDENCE.md#reproduce). Additions:
- `apps/web/scripts/pairs.replay.ts`: change-detector pairs (`PAIRS_CLIPS`, `PAIRS_DIR`).
- `apps/web/scripts/signals.replay.ts`: grid stats.
- `eval-observe-history.mjs --tag i3 --arms A,B --rep 2`: names the buffer variant and repeats a run. Re-score from a saved file with `--from` (no calls).
