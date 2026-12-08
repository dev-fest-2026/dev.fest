# Experiment: MediaPipe hand signals for the live heartbeat

Branch `claude/perception-signals-cbde5b` only. **Not merged into `development`.** Off by default.

## Question

Can general hand signals from MediaPipe Hand Landmarker (hand present, hands still, hands withdrawn,
hand covering the view) pick better moments for the heartbeat's looks than the pixel signals in
[change.ts](../../apps/web/src/components/live/change.ts)? "Better" means fewer looks, or an earlier
"Looks done", with no extra false corrections, at an acceptable cost.

**Merge criteria:** at least 25% fewer looks **or** "Looks done" at least 1 s sooner, **and** no
extra false corrections, **and** under 15 ms per frame on a laptop, **and** under 3 s init, **and**
off by default.

## What was built

| File | Role |
|---|---|
| `apps/web/src/components/live/signals.ts` | Pure `HandTracker`: landmarks → `{ moving, covering }` cue. Flag `NEXT_PUBLIC_PERCEPTION_SIGNALS` = `pixel` (default) or `hands` |
| `apps/web/src/components/live/handLandmarker.ts` | Lazy MediaPipe loader (VIDEO mode, 2 hands, GPU with CPU fallback), timing stats |
| `schedule.ts` | One optional input `hands?: HandCue`. Without it (pixel mode), behaviour is unchanged |
| `heartbeat.ts` | Optional dep `hands(now)`, read every sample |
| `LiveGuide.tsx` | Starts the hand source only when the flag is `hands` |
| `replay.ts`, `ReplayHarness.tsx`, `app/dev/replay` | Replay harness (development only) |
| `apps/web/scripts/mediapipe-assets.mjs` | `pnpm --filter web mediapipe:assets`: copies wasm from node_modules and downloads the model once into `public/mediapipe/` (git-ignored). No CDN at runtime |

**How the cue is used.** While a hand was seen in the last 10 s, the hand cue replaces the pixel
stillness test:

- The hands count as settled after 600 ms without landmark movement. The pixel wait is 1.5 s.
- When the hands leave the view, the moment settles after 400 ms.
- Moving hands hold back CHANGE and PERIODIC looks, even when few pixels change. A small finger or
  hand movement is under the pixel motion level (mean grey change 8), so today a CHANGE look can be
  sent while the hand is still moving.
- An optional "hand covers more than X% of the view" check skips every look except CONFIRM. It is
  **off by default**, because in GL-TEST-01 the hand *is* the work.

The triggers, the shared gate, the request budget, verification, voice and prompts are all
unchanged. No API or contract change. No finger-specific logic.

Settings: `NEXT_PUBLIC_HANDS_MOTION` (0.04 of hand size per sample), `NEXT_PUBLIC_HANDS_STILL_MS`
(600), `NEXT_PUBLIC_HANDS_COVER_SHARE` (0 = off).

**Tests:** `apps/web` `npx vitest run`: 44 pass (the 30 existing, plus 10 for signals and the hand
cue in `nextLook`, 1 heartbeat wiring test and 3 for replay scoring). Lint and `tsc --noEmit` are
clean.

## Replay harness (no Gemini requests)

`http://localhost:3001/dev/replay` (development only). It steps a local clip through the real
`Heartbeat`, one sample per 400 ms of clip time, on a simulated clock. It runs the clip once per
source: `pixel`, then `hands`. Gemini is mocked identically for both: a fixed answer time (default
3 s) and `change` set when a marked action ended since the previous look. Frames are judged by the
same dark/blur check as live.

Mark each action by holding Space while the clip plays, or type ranges such as `2-3.5, 6-7.2`.
Clips stay on the machine. Choose a file, or put it in `apps/web/public/replay/` (git-ignored) and
open `?clip=/replay/name.mp4`. A `name.marks.json` next to the clip is loaded too. `?delegate=CPU`
forces the CPU path.

Reported metrics:

- looks, and looks per action
- useful looks: the first look after an action ends and before the next one starts
- wasted looks
- mid-action looks: frames taken during an action, a proxy for false or unclear corrections
- the share of actions followed by a look
- delay from action end to look, as mean and median: the proxy for "Looks done"
- skipped frames
- ms per heartbeat sample
- hand detection timings: init, first frame, mean and max
- download bytes

The full report is in the console (`[replay] {...}`) and in `window.__replay`.

## Results so far

### Download size (measured, cold load from `next dev`)

| File | Transferred | Decoded |
|---|---|---|
| `vision_wasm_internal.wasm` | 4.28 MB (gzip) | 14.94 MB |
| `hand_landmarker.task` | 7.82 MB | 7.82 MB |
| `vision_wasm_internal.js` | 0.08 MB | 0.34 MB |
| tasks-vision JS chunk | 0.05 MB | 0.26 MB |
| **Total, `hands` mode only** | **12.2 MB** | **23.3 MB** |

In `pixel` mode nothing of this is loaded. The JS chunk is a dynamic import, fetched only when the
detector starts.

### Smoke run: synthetic clip, no hands (pipeline check only)

This was a 16 s canvas clip: a block slides in at 3–5 s, a part appears at 10–11 s.

| | pixel | hands |
|---|---|---|
| Looks | 2 (both useful, CHANGE) | 2 (the same frames) |
| Mid-action looks | 0 | 0 |
| Actions covered | 2/2 | 2/2 |
| Delay from action end | 1.4 s | 1.4 s |

These are identical, as designed: with no hand in view the cue is absent and the pixel rules decide.
This confirms that `hands` mode does not change behaviour on scenes without hands.

**Timing from this run is not usable.** The browser pane ran as a hidden background page. Its pixel
heartbeat sample itself took 55–61 ms, where a few ms is normal. That is roughly 10–20× slowdown.
For the record, the hidden-pane hand detection:

| Path | Init | First frame | Later frames |
|---|---|---|---|
| GPU | 7.8–9.8 s (cold, served by `next dev`) | 34–54 s (warm-up) | about 67 ms |
| CPU | 13.4 s | 0.8 s | 323 ms mean |

None of these can be compared with the <15 ms / <3 s criteria.

### Pending: needs a real clip and a visible browser

1. **Record clips.** Record one or two short clips (30–60 s) of the finger test, plus ideally one
   small assembly task, with the laptop camera. Keep them local: `apps/web/public/replay/` is
   git-ignored.
2. **Replay them.** Run `pnpm --filter web mediapipe:assets` once, then the web app on :3001. Open
   `http://localhost:3001/dev/replay?clip=/replay/<name>` in Chrome, with the window in view. Mark
   the actions with Space and click **Run both**. Repeat with `&delegate=CPU`.
3. **Fill in this table** from the `[replay]` console line:

| Metric | pixel | hands | Criterion |
|---|---|---|---|
| Looks / action | – | – | −25% |
| Wasted looks | – | – | |
| Mid-action looks (false-correction proxy) | – | – | no increase |
| Actions covered | – | – | no decrease |
| Delay from action end to look | – | – | −1 s |
| Hand detection ms/frame (GPU / CPU) | n/a | – | < 15 ms |
| Init (warm cache) | 0 | – | < 3 s |

A live A/B with real Gemini (20 requests per day per model on the free tier) only with the user's
go-ahead.

## Recommendation (for now): do not merge

- **No measured benefit yet.** The only data is a hand-free smoke run, where both modes are equal
  by design.
- **Cost is high for a demo two days out.** 12 MB to transfer (23 MB decoded). A cold init took
  8–13 s here; it may be lower in a visible, warm-cached browser, but that is unproven. There is
  also a one-off GPU warm-up of tens of seconds in this environment.
- **Risks found while building:**
  - While a hand is tracked, other movement in the view (a part sliding, the camera shaking) no
    longer holds a look back.
  - A detection that drops out for one frame counts as movement.
  - Detection runs on the main thread.

Expected upside, to be confirmed by the replay: fewer mid-action CHANGE looks, because small hand
movements are seen as movement. Also an earlier settle (0.6 s instead of 1.5 s), which can bring a
look up to about 0.9 s sooner when the minimum gap is not what holds it back. Both matter most in
GL-TEST-01.

Merge only if the replay on real clips meets the criteria above. Even then, keep `pixel` as the
default. OpenCV.js remains out of scope.

---

# Step 3: optical flow and camera motion (`NEXT_PUBLIC_PERCEPTION_SIGNALS=flow`)

**Question:** can sparse optical flow do better than pixel differences in two ways? First, by
catching small movements in the scene that the mean grey change misses. Second, by not taking a
moved camera for a new state?

**Built in plain TypeScript.** This adds no dependency and no download, and every part is
unit-tested. OpenCV.js remains an option if the replay shows this implementation is not good enough.

| File | Role |
|---|---|
| `flow.ts` | Image pyramid, Shi–Tomasi corners, pyramidal Lucas–Kanade with a forward-backward check |
| `motion.ts` | RANSAC similarity model of the camera (shift, rotation, zoom). Per-frame motion: camera displacement, share and speed of points moving on their own, direction, region, lost share. `MotionSummary` over time: active time, path, net direction, reversals (a repetition proxy) |
| `flowSignals.ts` | `FlowTracker`: 160×120 grey frames at about 10 fps, between heartbeat samples too. Returns a cue: `moving` (camera moved, a part moved, or many points were lost, within the last 600 ms) and `shift` (camera drift in thumbnail pixels) |
| `change.ts` | `changedShare` can centre its ±3 px search on a known drift. A drift too large to compare counts as a change |
| `heartbeat.ts` | Adds up the drift since the observed frame and uses the compensated share for looks. Boxes still use the uncompensated share, because they need the same view |
| `signals.ts`, `schedule.ts` | The hand cue is generalised to `SignalCue { moving, covering, shift? }`. `nextLook` still takes one optional input (`cue`) |

Settings: `NEXT_PUBLIC_FLOW_FPS` (10), `NEXT_PUBLIC_FLOW_LOCAL_SHARE` (0.08) and
`NEXT_PUBLIC_FLOW_STILL_MS` (600). A blank view with nothing to track gives no cue, so the pixel
rules decide. The `MotionSummary` since each look is logged in the replay (`looks[].motion`). It is
**not sent** to `/observe`: that is step 5 and needs approval, because it changes the API.

The replay harness now runs `pixel`, `flow` and `hands` on the same clip. Flow tracks every 100 ms of
clip time, and the heartbeat still samples every 400 ms.

What a clip set should show (to fill in):

| Metric | pixel | flow | Criterion |
|---|---|---|---|
| Looks / action | – | – | −25% |
| Wasted looks on a clip with only camera movement | – | – | fewer |
| Mid-action looks | – | – | fewer, not more |
| Actions covered | – | – | no decrease |
| Delay from action end to look | – | – | no worse (flow settles at 0.6 s, pixel at 1.5 s) |
| Flow ms/frame (laptop, visible tab) | n/a | – | < 15 ms at 10 fps |

**Review fixes and known limits** (independent review of step 3):

- Drift compensation only ever *lowers* the change share (`min` of plain and compensated). A large
  textured hand that RANSAC takes for the camera therefore cannot invent a change.
- In flow mode, pixel motion in a sample still counts as moving (`withPixels`). A hand over a plain
  surface leaves no tracks to follow.
- Known limits:
  - Drift is not added up when no camera model is found (fast pan, more than 40% of points lost),
    which can cause extra looks.
  - A "Look now" between two samples can be off by up to 400 ms of drift.
  - With 3 pyramid levels on 160×120, flow follows at most about 15–25 px of movement between
    frames. Faster movement shows up as lost points, which also counts as moving.
- Measured in Node: tracking 60 points on 160×120 takes about 3.7 ms per frame pair. That excludes
  reading the frame from the video. Browser numbers still need a visible run.

---

# Results: four modes on recorded finger clips (mocked Gemini, 3 s answers)

**Clip 2:** 98.7 s, with 7 marked actions. Hand timings were taken partly with the pane hidden, so treat them as an upper bound.

| Metric | pixel | flow | hands | combined |
|---|---|---|---|---|
| Looks | 12 | 12 | 11 | 11 |
| Useful / wasted | 6 / 6 | 6 / 6 | 7 / 4 | 7 / 4 |
| Mid-action looks | 1 | 1 | 2 | 2 |
| Actions covered | 6/7 | 6/7 | 7/7 | 7/7 |
| Delay from action end to look (mean) | 2.66 s | **2.26 s** | 4.36 s | 4.36 s |
| Cost | ~0 | ~8 ms/frame (clip 1) | 98 ms mean, 2 s max (GPU); init 1.6 s; first frame 5.8 s | same as hands |

**Clip 1 (30 s, re-marked):** every mode had 3/3 useful looks and 0 mid-action looks. Flow and hands looked about 2.4 s sooner than pixel.

**Reading:**

- Looks are every ~8.4 s in all modes. The 5 s gate plus the 3 s answer limits the look rate, not the signal source, so no mode reaches the −25% looks criterion.
- Flow beats pixel on delay (−0.4 s here, −2.4 s on clip 1) at the same look count, with no extra mid-action looks, at about 8 ms per frame.
- Hands cover one more action, but look later and look mid-action once more. Their cost is 6–7× over the 15 ms budget.
- Combined behaves exactly like hands. While a hand is tracked, the hand cue dominates and flow adds nothing on these clips.

**Recommendation:** do not merge hands or combined. Flow is the only candidate, behind the flag, off by default, after one more clip with only camera movement (the drift case is still unmeasured). Keep all four modes on this branch for benchmarking.

**Clip 3 (camera only):** 92.7 s, with no actions, so every look is wasted. The camera was panned and shaken a few times over a still desk.

| | pixel | flow | hands | combined |
|---|---|---|---|---|
| Looks (all wasted) | 6 | **10** | 6 | 10 |
| Triggers | 4 CHANGE, 2 MOVING | 10 CHANGE | same as pixel (no hand seen) | same as flow |

Flow does **worse** than pixel when only the camera moves: it sends a CHANGE look at almost every gap. Drift compensation is not removing camera moves. There are two likely causes, which still need diagnosing:

- Drift is not added up when there is no camera model (fast pans, many lost points).
- After a pan the view really is different, beyond the ±3 px search.

Flow's shorter settle time (0.6 s) then turns each pan into an early CHANGE look.

**Updated recommendation:** merge nothing yet. Flow needs a camera-motion fix first and a re-run on all three clips.

**Clip 4 (slow camera moves only):** 97 s, with no actions. The camera made 4–5 slow, small moves, each followed by a hold.

| | pixel | flow | hands | combined |
|---|---|---|---|---|
| Looks (all wasted, all CHANGE) | 10 | 11 | 10 (= pixel) | 11 (= flow) |

Slow moves do not help: both modes look at almost every gap (~8.4 s). That is about twice the number of moves, so even the holds are seen as new states. The move speed is therefore not the main cause. Most likely the view after a move differs from the last observed frame by more than drift compensation recovers, and pixel has the same weakness.

The fix belongs in the change test: re-align the thumbnail to the observed frame over a wider range, or accept a camera-only change as "same state". Faster tracking alone will not fix it.

## Frame alignment with flow's camera estimate

### Root cause (measured on clip 4, at each look)

- **Flow's drift is right.** It matches the best brute-force alignment within ±10 px to about 1 px (for example, flow 5.6 px against best 6 px).
- **The alignment is not the problem.** Even at the best whole-pixel shift, 12–25% of pixels still change after a camera move, and 4–6% at looks without a measurable move. The threshold is 0.5%.
- **The leftover change sits on edges.** 60–100% of the changed pixels lie on edges. Fitting a brightness gain changes nothing. Allowing ±1 px local tolerance cuts the residual about 10× (20% → 2%, 12% → 0.2%).

So the false changes are edges off by a sub-pixel amount, plus slight parallax. Correcting the shift alone cannot remove them.

### Fix (flow and combined modes only; pixel mode unchanged)

- **`alignedChangedShare` (`change.ts`).** It aligns on the drift (±1 px). A pixel counts only if none of its 3×3 neighbours in the other frame matches it, checked in both directions (added or removed).
- **Confidence gate.** `FlowTracker` marks a cue's shift untrusted when the camera moved in a frame without a reliable model (fewer than 60% inliers, too many tracks lost, or too few points). From then until the next look, the heartbeat keeps the existing test (the ±3 px test, centred on the drift when there is one).
- **Tests (80 pass).** On sub-pixel-rendered scenes, the aligned test still counts:
  - a 3×6 px part that appeared or disappeared during a move
  - a part moved by 3 px, with or without a camera move
  - a recoloured part
  - a parallax-like view when the drift is untrusted (it falls back to the plain test)

  A stricter variant (a pixel must fail in *both* directions) hid a small part, so it was rejected.

### Re-run (flow mode, mocked Gemini)

| Clip | Before: looks / wasted | After: looks / wasted | Notes |
|---|---|---|---|
| 4: slow camera, no actions | 11 / 11 | 10 / 10 | Residual drops 10×, to 0.5–0.9% at most looks. Still just above 0.5% |
| 3: fast camera, no actions | 10 / 10 | 10 / 10 | Residual 20–40% after fast moves: not sub-pixel error; the plain test is correctly kept |
| 2: finger, 7 actions | 12 / 6 | 10 / 4 | Useful 6 → 6, covered 6/7 → 6/7, **mid-action 1 → 3**, mean delay 2.26 → 3.73 s (median 2.58 s) |

**Reading:** the root cause is confirmed and the fix removes most of the edge noise without hiding the small changes tested. On these clips it saves only 1–2 looks, because the remaining residual sits just above the 0.5% threshold. On clip 2 it moved looks into actions (3 mid-action). Lowering sensitivity further would start hiding small parts, which the tests forbid, so I have not tuned it to the clips.

**Recommendation:** keep it on the branch, flag-only. Do not merge. A real gain needs a different decision rule (for example, tell the model that the camera moved instead of skipping the look), not a looser pixel test.

## Motion evidence for Gemini (A/B): tooling ready, not run

- **Built.** `apps/api/scripts/eval-motion-evidence.mjs` and replay `?export=1`. Arm A gets the frame only. Arm B adds `motionSinceLastLook` from flow's `MotionSummary`. Both arms use the same prompt, model and memory chain, and are scored against the action marks.
- **Not run.** On 2026-12-08 all 20 calls were refused with 402 (AI Studio prepaid credits depleted). Clip 2's export is saved locally.
- **Already seen in the evidence.** The moving region usually falls on the hand. Active time is almost always 0–0.2 s, because one finger stays under the 10%-of-points activity share. The evidence may be too thin to help until that is revisited.
- Flow stays unmerged.

### A/B result, clip 2 (2026-12-08, gemini-3.5-flash-lite, step-2 context, 20 calls)

| | A: frame only | B: frame + motion evidence |
|---|---|---|
| Answered | 10/10 | 9/10 (1 unavailable) |
| Actions named (change reported after a marked action) | 2/6 | 2/6 |
| False changes (no action since the last look) | 1/4 | 1/3 |
| MISTAKE candidates | 5 | 4 |
| MISTAKE candidates during an action | 2 | 1 |

**Reading.** There is no meaningful difference. The sample is small (10 looks, one missing answer), so a difference of 1 is noise.

- Both arms name the same index-finger raise. B adds "upward", matching flow's direction.
- Each arm names one action the other misses.
- The motion evidence is weak, as expected. Active time is 0–0.2 s at every look, because a single finger stays under flow's activity share. The moving box is often large or off the finger.
- Both arms miss most actions (2/6). The bigger problem is the frame-only observation itself, not the missing motion context.

**Recommendation:** do not merge flow. Before any rerun:

- make the evidence meaningful: a per-region active time that counts small local motion, not the 10% share
- run more looks (several clips, at least 30 per arm)

### Model comparison, clip 2: Flash Lite vs Flash (2026-12-08)

| | Flash Lite A | Flash Lite B | Flash A | Flash B |
|---|---|---|---|---|
| Answered | 10/10 | 9/10 | 10/10 | 9/10 |
| Actions named (after a marked action) | 2/6 | 2/6 | 3/6 | **4/5** |
| Changes on looks with no ended action | 1/4 | 1/3 | 2/4 | 2/4 |
| MISTAKE candidates | 5 | 4 | 6 | 6 |

A = frame only; B = frame plus flow motion evidence. All arms use the same frames, prompt, temperature 0 and memory chain.

- **Flash names more actions, and names them precisely**, for example "ring finger and little finger extended" and "index and middle fingers raised". Flash Lite's descriptions were vaguer or missing.
- **Flash with motion evidence was the best arm (4/5).** It was the only arm to name the thumb actions at 13.6 s and 22.0 s. With Flash Lite, the evidence made no difference.
- **The "changes on looks with no ended action" are mostly looks taken during a movement.** There Flash names the finger that is rising, which is arguably right, not a false report. Only the 31.2 s look is truly idle, and no arm reported a change there.
- **MISTAKE candidates are not meaningful here.** The context is fixed to step 2, while the clip goes through all five fingers, so later fingers look premature.
- **Sample:** one clip, 10 looks, one unanswered call in each B arm. This is a direction, not proof.

**Conclusion:** the 2/6 is mainly a model limit. A stronger observe model is the first lever, and motion evidence may help only on top of a capable model. Next:

- repeat on more clips, with the step context following the clip
- weigh Flash's quota (20 a day) and latency against Flash Lite's 500 a day
