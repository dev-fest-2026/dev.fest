# Heartbeat evidence buffer and multi-frame observe (2026-12-08)

Goal: make the live heartbeat responsive without overlapping requests and without new libraries
(pixel signals only), and give Gemini the action between two looks, not only its end state.

## What changed

| Area | Change |
|---|---|
| Cadence (`heartbeat.ts`) | **Bug fixed:** `minGapMs` was counted from the *answer* (`lastLookAt` set in `finally`), so looks came every gap + answer time (5 s + 3 s ≈ 8–8.4 s). It now counts from the *request*. One look in flight is unchanged |
| Motion (`change.ts`) | The mean grey difference averages one finger away (~1% of the picture moves, the mean stays at ~2 against a threshold of 8). So `moving` never fired for finger moves, and CHANGE looks were taken mid-action. A local signal was added: `localMotion` (≥0.5% of pixels change strongly between samples, 1 px of tremor tolerated) |
| Settle (`schedule.ts`) | `stillMs` is now 1200 ms (was 1500). Now that it really engages for small moves, it is kept short |
| Priority (`schedule.ts`) | When movement stopped after the last request and the picture changed, the CHANGE look comes after `priorityGapMs` (2 s) instead of 5 s. It skips the periodic back-off but keeps single flight, the settle time and the failure back-off |
| Evidence (`evidence.ts`) | While a look is in flight or held back, up to 4 keyframes (480 px JPEG with capture time) are kept: one when the scene settles after movement, and at most one every 1.5 s during movement. When full, moving frames are dropped first. Frames taken after the last movement are left out (same picture as the current frame). They are sent once and then cleared. A step change or a check clears them |
| Contract (`packages/shared`) | `/observe` has an optional `previousFrames: [{ frame, secondsAgo }]` (oldest first, at most 4, ≤150 KB each, Zod). Older clients still work. The API body limit is 3 MB |
| Prompt (`observe-v3`) | Earlier frames are used only to recognise the action. State, criteria, mistakes and visibility are judged on the current frame, and boxes go on the current frame |
| `decide.ts` | `change: "none"` / `"nothing changed"` is now treated as no action. Before, the UI showed "Action since last look: none" |
| Flag | `NEXT_PUBLIC_OBSERVE_HISTORY` (default **on**, `off` = single frame as before) |

These are unchanged: CONFIRM for a possible mistake, the periodic back-off, the dark/blurry skip, and the failure back-off with 409/401/429 handling. Poor visibility already reaches the person: the model's `viewRequest` becomes the "Can't see it clearly" warning (shown and spoken). The phase chip shows "Can't see clearly" at once, and a dark or blurry frame shows a hint without spending a request. No UI change was needed.

## Cadence, before and after

**Unit scenario** (`heartbeat.test.ts`, "cadence"): 3 s mocked answer, 5 s gap, a scene that changes every 2.5 s.

| | Gaps between looks |
|---|---|
| Before (old controller, same test) | 8.0, 8.0, 11.6, 8.0, 8.0 s |
| After, priority off | median 5.2 s (one 6.4 s, when a look met a scene change and waited for it to settle) |
| After, defaults (priority 2 s) | 3.2–4.4 s (bounded by the 3 s answer) |

**Clip 2 replay** (98.8 s real finger clip, 7 marked actions). It runs through the real `Heartbeat` on a simulated clock with a 3 s mocked answer (`apps/web/scripts/replay-heartbeat.replay.ts`):

| | Before | After |
|---|---|---|
| Looks | 12 | 18 |
| Gap between looks | 8.0 s, every time | median 4.4 s (3.2–8.4) |
| Looks taken mid-action | 5 | 1 |
| Action end → next look (median) | 6.9 s | **1.5 s** |
| Keyframes sent | – | 32 (0–3 per look) |

Cost: 1.5× the requests on this clip (18 vs 12, about 11 a minute). `NEXT_PUBLIC_OBSERVE_MIN_GAP_MS` / `PRIORITY_GAP_MS` trade this off.

## Eval: single vs multi-frame (Flash Lite)

`apps/api/scripts/eval-observe-history.mjs` scores the 18 looks of the replay above. Arm A gets the current frame only; arm B also gets that look's keyframes. Both arms use the same looks, prompt (observe-v3), model (`gemini-3.5-flash-lite`), temperature 0 and the real `decide()` with memory. The step context is step 2 (raise the index finger). Truth was read from the frames (`clip2-step2-truth.json`): 15 looks are scored, and fist and mid-action frames are not.

| | A: single frame | B: + earlier frames |
|---|---|---|
| Answered | 18/18 | 18/18 |
| State correct | 10/15 (67%) | **14/15 (93%)** |
| Missed premature fingers (MISTAKE) | 5 | 1 |
| False MISTAKE | 0 | 0 |
| Action named after an action ended | 0/7 | 1/7 |
| Change reported with no action | 1/10 | 0/10 |
| Median latency (incl. retries on 503) | 8.0 s | 8.4 s |

**Reading.** There is no regression, so the flag stays on. The gain is in *state*, not in naming: with the evidence, Flash Lite sees that the middle, ring and little fingers went up (premature for step 2). From the end frame alone it kept saying "looks done". Flash Lite still rarely *names* the action (1/7). The earlier Flash experiment (4/5 with motion context) suggests the observe model is the next lever.

**Limits.** This is one clip and one run (39 calls: 36 plus 3 retries after 503s, no 429). The step context is fixed while the clip goes through all five fingers. Flash was not run (20 a day).

## Not run

`finger-cases.json` photo sequences: `docs/visual-perception/photos/` is empty, so `eval-vision.mjs` has nothing to score. The clip above replaced it.

## Reproduce

```
# 1. Frames: play the clip in a browser page and save { duration, frames: [{ t, thumb[64*48], jpeg640, jpeg480 }] }
#    every ~0.4 s (seeking this MediaRecorder webm returns the same frame each time).
# 2. Replay (apps/web):
REPLAY_FRAMES=clip2.frames.json REPLAY_MARKS=clip2-finger.marks.json REPLAY_OUT=clip2.looks.json \
  npx vitest run --config scripts/vitest.replay.config.mts
#    REPLAY_HEARTBEAT=<old heartbeat.ts> replays another controller version; REPLAY_HISTORY=off.
# 3. Eval (apps/api, after npx nest build; key from the env file, never printed):
node --env-file=.env.development.local scripts/eval-observe-history.mjs --looks clip2.looks.json \
  --truth ../../docs/visual-perception/clip2-step2-truth.json --delay 2000 --save observe-history-clip2.json
```
