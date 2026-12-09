# Spatial Visual Guidance: gap analysis and roadmap

> Branch `experiment/spatial-guidance` (from `experiment/combined-perception`). Status: **Phase 0
> done, nothing implemented yet.** Statuses below were checked against the code and tests, not the
> plans. Related: [ARCHITECTURE.md](../ARCHITECTURE.md), [ARCHITECTURE-CHANGES.md](../ARCHITECTURE-CHANGES.md).

## 1. Intended experience

The camera view shows **what to do, where, and how**, before and during each step, and **where a
mistake is and how to fix it**, attached to the physical target as the camera or object moves.
Voice and text say the same thing. Driven by the workflow (manual → steps), not by the demo task.
Advisory only: no graphic can approve or advance a step (`/verify` + rule engine keep that role).

| Situation | Visual response |
|---|---|
| Step not started | Highlight the target part, arrow showing the required movement, short label |
| Correct action in progress | Keep the target highlight and arrow attached to the moving part |
| Wrong part moved / wrong state | Red highlight on **the actual wrong part**, arrow showing the correction |
| Mistake corrected | Remove the red indicators, restore the step guidance |
| Required state reached | Success indicator + "Check my step" |
| Target hidden or position unsure | Hide spatial graphics, show a visibility hint |
| Step approved | Guidance for the next step |

## 2. What exists today (verified)

| Capability | Where | Status |
|---|---|---|
| Boxes per **required object** (e.g. "hand"), `[ymin,xmin,ymax,xmax]` 0–1000 | `perceptionModelSchema.objects`, `decide()` → `highlights` | Implemented; unit-tested; **accuracy never measured** |
| Box rendering (CSS rectangles + label), front-camera mirroring | `overlay.ts`, `LiveGuide.tsx` | Implemented, tested (mapping only) |
| Stale-box guard: boxes hidden as soon as the picture changes | `Heartbeat.onScene` | Implemented, validated. **Means boxes vanish whenever anything moves: no tracking** |
| Action / state / mistake recognition (text) | `/observe`, Live observer, `decide()` | Implemented, validated on finger clips (accuracy ~80–90 % per criterion) |
| Mistake with correction text | `mistake.correction` | Implemented. **No location: which part is wrong is only in words** |
| Voice + on-screen text, repetition control | `voice.ts`, `LiveGuide` | Implemented, validated in real runs |
| Proactive text before a mistake | step instruction on entry; message only on confirmed findings | Partial: silent while in progress (by design) |
| Point tracking (Lucas–Kanade, forward–backward check), ~8 ms/frame at 160×120 | `flow.ts` on `claude/perception-signals-cbde5b` | Implemented and unit-tested on that branch; **rejected for look scheduling, never tried for anchoring** |
| Hand landmarks (21 points) | `handLandmarker.ts` on the same branch | Works; **98 ms/frame, 12 MB download, slow init**: too heavy as a default |
| Arrows, paths, rotation, ghosts, success/visibility badges | – | **Missing** |
| Part-level targets (a finger, a screw) in the step data | – | **Missing**: steps list objects, not the part to act on or the motion |
| Coordinates tied to the frame they came from (latency compensation) | `capturedAt` exists on Live reports only | **Missing** for drawing |

## 3. Gaps

1. **Contract gap.** Neither the step nor the observation says *which part* to act on, *which
   motion*, *where it should end up*, or *where a mistake is*. Fix: a small spatial section in the
   existing observation (same request, no extra Gemini call) and an action hint in the step
   (generated at ingestion, editable by the expert).
2. **Tracking gap.** Gemini answers every 1.5–9 s about a frame that is already old; the overlay is
   hidden on any change. Pixel-change detection says *that* something moved, not *where to*. Fix:
   carry each Gemini anchor forward with local point tracking between answers, and drop it when the
   points are lost.
3. **Rendering gap.** Only rectangles. Fix: one Canvas 2D layer with a few general primitives.
4. **Guidance-state gap.** No rule maps phase → which graphics to show. Fix: a pure function in the
   guidance layer (instruction / in-progress / correction / ready / uncertain).
5. **Accuracy unknown.** Nobody has measured whether Gemini's boxes or points land on a finger.
   This decides everything else, so it is measured first (Phase 1).

**Placement.** No new AI system and no new backend module. Spatial fields extend the existing
perception contract (`packages/shared/perception.ts`, `decide()`); the tracker, guidance state and
renderer are client modules next to the heartbeat (`apps/web/src/components/live/guidance/`). Shared
code stays task-agnostic: nothing knows about fingers.

## 4. Decisions (proposed)

| # | Decision | Alternatives | Reason |
|---|---|---|---|
| S1 | Gemini locates (semantic grounding), a local tracker carries the anchor between answers | Gemini every frame; MediaPipe as the locator | Gemini knows *which* part; it is too slow to follow motion. Tracking points is task-agnostic and cheap |
| S2 | Tracker = existing `flow.ts` (LK points inside the target box) | OpenCV.js (~8 MB), MediaPipe (hands only, 98 ms) | Already written and tested, ~8 ms/frame, no download, works for any object |
| S3 | Coordinates come with the existing observation, no extra request | separate "guidance" call / `update_visual_guidance` tool call | No extra API cost or latency; one answer = one consistent picture |
| S4 | Canvas 2D renderer, 2D image-space primitives | SVG, Three.js, WebXR | Simplest smooth option at 30–60 fps; 3D needs pose/depth we do not have |
| S5 | Anchor invalidated → graphics hidden | keep last position | "Never show misleading guidance" |
| S6 | MediaPipe only as an optional per-task locator if Phase 1 shows Gemini cannot point at fingers | default dependency | Keeps the engine general; avoids 12 MB and the GPU warm-up |

## 5. Contract sketch (Phase 1 confirms or changes it)

Added to the model's per-frame answer (both `/observe` and Live use the same schema):

```ts
spatial: {
  target:  { label, point: [y, x], box2d } | null,   // the part to act on now
  goal:    [y, x] | null,                             // where the target should end up (arrow end)
  motion:  'raise'|'lower'|'move'|'push'|'pull'|'rotate_cw'|'rotate_ccw'|'none',
  wrong:   { label, point: [y, x], box2d, motion } | null   // the part in a wrong state + the fix
}
```

Added to the step (ingestion, expert-editable): `action: { target: string, motion }` so the model
is told which part matters and only has to find it.

Renderer input (client, after tracking): `{ mode, primitives: [{ kind, anchorId, points, label }], validUntil }`.

## 6. Roadmap

| Phase | Problem | Reuses | Done when |
|---|---|---|---|
| **1** Spatial accuracy + contract | Can Gemini (Live, Flash Lite) point at the right finger? | recorded finger frames, eval scripts | ≥ 80 % of points inside the correct finger on recorded frames, in both observers; contract fixed |
| **2** Renderer | Draw primitives correctly on the video | `overlay.ts` mapping | Canvas layer with highlight, marker, arrow, label, success, visibility badge; mirroring/aspect tested; no AI needed to test |
| **3** Anchor tracking | Keep graphics on the moving target | `flow.ts` | On replay: anchor error < 10 % of frame width while the hand moves; hidden within 0.5 s when lost; re-acquired at the next answer |
| **4** Proactive guidance | Show the next action before it starts | `decide()` phases, voice | Target + arrow shown before the action; matches voice/text |
| **5** Visual correction | Point at the wrong part and show the fix | `mistake`, confirmations | Red marker on the actual wrong finger, removed once corrected |
| **6** Polish | Animation, paths, rotation, ghosts | renderer | Only after 1–5 work |
| **7** Validation | Finger scenarios A–G + one non-finger task | camera runs | Measurements in §7 recorded |

Order is strict: 1 decides whether S2/S6 hold; 2 can start in parallel with 1.

## 7. Acceptance measurements

Point accuracy (inside the correct part), anchor error during motion, time to hide when lost,
re-acquisition time, correct proactive guidance rate, false corrections per 100 looks, guidance
latency, frames per second while rendering + tracking, extra tokens per look, and the same set on
one non-finger task.

## 8. Risks and open questions

- Gemini point/box accuracy on small parts (fingers) is unknown: the main risk.
- Coordinates refer to a frame 1.5–9 s old; tracking must bridge that gap from the captured frame.
- Hands are low-texture: LK points may be few; may need the box centre + motion of the box's points.
- Time: deadline 2026-12-10, and Firebase + deploy is still open (docs/TODO.md item 1).

## 9. Phase 1 results: can Gemini locate parts? (2026-12-09)

`apps/api/scripts/live-eval/spatial-probe.mjs`: 10 finger frames (clips 1–2, every finger state)
and 2 desk frames (container, bottle, coat/mug), 2 runs, Flash Lite and Live (fresh session per
frame). Each answer: per part a state, a point and a box on the 0–1000 grid. Scored **by eye** on
the drawn points (frames are local, never committed); "correct" = the point lies on the right part.

| | Flash Lite | Live |
|---|---|---|
| Fingers, run 1 (point on the right finger) | ~33/40 (83 %) | ~31/39 (79 %) |
| Clear frames (fist, one or two raised fingers) | all correct | all correct |
| Overlapping raised fingers in front of the face (clip 2, 80 s) | 2/5 both runs, same mistake | 2/5 run 1, better run 2 |
| Whole hand mirrored (thumb named little finger, etc.) | never | 1 of 20 hand answers |
| Same point in both runs (< 80/1000 apart) | 44/53 | 37/55 |
| Desk objects (box + point on the object) | 6/6 | 6/6 |
| Median time per answer (standalone call) | 2.3 s | 2.9 s |

**Reading:**
- Gemini finds **where** things are well: fingertips, the hand, desk objects. Boxes and points land
  on the part.
- **Which finger is which** is the weak point: right on clear views, wrong when raised fingers
  overlap, and Live occasionally flips the whole hand. For Scenario D ("point at the wrong finger")
  a wrong identity is worse than no graphic.
- Answers are 2–3 s old when they arrive, so graphics need local tracking regardless (S1/S2 stand).

**Decision options for part identity on hands:**
1. Gemini only, shown only after two looks agree (the existing confirmation streak) and hidden
   otherwise. Simplest; misses the hard frames.
2. MediaPipe Hand Landmarker as an optional locator for hand parts: fixed anatomical identity
   (landmark 4 = thumb tip, 8 = index tip…) and its own tracking at video rate. Cost measured
   earlier: ~98 ms/frame (upper bound), 12 MB download. Gemini still says *which* finger matters
   and *whether* it is right; MediaPipe only says where each finger is. Objects keep Gemini boxes +
   point tracking.

### MediaPipe Hand Landmarker, offline check (same frames)

Python `mediapipe` 1.3.0 + `hand_landmarker.task` (float16) in a scratch venv, CPU. Not added to the
app. Fingertips drawn and checked by eye; finger states derived from tip vs. middle-joint distance
to the wrist.

| | Gemini Live (run 1) | MediaPipe |
|---|---|---|
| Frames with every finger in the right place | 7/10 | 8/10 |
| 56 s frame (two fingers up, in front of the face) | correct | **no hand found** (safe: nothing drawn) |
| 80 s frame (four fingers overlapping the face) | wrong (middle placed on palm) | **wrong skeleton** (index drawn on the thumb), states still right by chance |
| clip 1, 25 s (palm open, little finger folded) | **whole hand flipped** | correct |
| Same answer on a repeat | 37/55 points | identical (deterministic) |
| Time per frame | 2–3 s (network) | 21 ms median here (Python, CPU); 67–98 ms measured earlier in the browser (GPU), 8–13 s start-up, 12 MB |
| Over the whole clips (2 fps, VIDEO mode) | – | clip 2: hand in 184/190 frames, finger sequence follows the real one (thumb → +index 34 s → +middle 52 s → +ring 67 s → +little ~80 s), flickers ring/little while overlapping (78–84 s). Desk clip: 0 false hands |
| Objects (container, bottle, a furniture part) | yes | **no**: hands only |

**Verdict.**
- MediaPipe is more consistent (no flipped hands, same answer every time) and fast enough to follow
  a hand at video rate. It does **not** solve the hard case: on overlapping fingers both fail, on
  different frames.
- For GuideLens's real use (assembling objects) it only answers "where is the hand", never "where
  is the bracket/screw/panel". The parts the guidance has to point at still need Gemini + a generic
  tracker.
- **Decision: not integrated.** The core stays general: Gemini locates (with the two-look
  confirmation before a part marker is shown), the generic point tracker (Phase 3) keeps graphics
  attached. MediaPipe is reconsidered only as an optional hand-part locator behind the same anchor
  interface if Phase 3 shows the generic tracker cannot keep a marker on a finger.
- Demo implication: perform the finger task with the hand clear of the face; both methods are
  right on clear views.

## 10. Phase 2: drawing layer (built 2026-12-09)

`apps/web/src/components/live/guidance/`. Replaces `overlay.ts` (DOM boxes). No AI, no state.

| File | Role |
|---|---|
| `scene.ts` | The vocabulary: `region` (box), `marker` (point), `arrow` (from → to), `rotate` (point, radius, direction), `badge` (status line); tones `guide` / `wrong` / `success` / `caution`. Coordinates = Gemini's 0–1000 grid of the unmirrored frame. `highlightsScene()` turns today's perception highlights into regions. |
| `layout.ts` | Grid → pixels; mirroring flips x and rotation direction; clamps to the frame; drops malformed coordinates; keeps labels inside the view. |
| `draw.ts` | Canvas 2D drawing; dark halo under every stroke for contrast; sizes scale with the preview width. |
| `GuidanceLayer.tsx` | Canvas over the preview; follows size and pixel density; redraws when the scene changes. |
| `app/dev/guidance` | Dev-only preview of each situation (instruction, rotate, correction, success, uncertain, edges) over any local picture. 404 in production. |

The task page now draws its existing highlights through this layer, under the same rule as before
(only while the picture matches the analysed frame, never during a check). Perception, decision,
verification and progression are unchanged. Paths and ghost shapes are left for Phase 6. Label
wording (e.g. "clockwise" in a mirrored view) is the guidance rules' job (Phase 4), not the renderer's.

**Checked:** 8 unit tests (mapping, mirroring, clamping, invalid input, label placement, every
primitive drawn in its tone), type-check, lint, and every sample viewed in the browser, mirrored and
not. **Not checked:** the task page with a real camera (the drawing input there is unchanged).

## 11. Phase 3: spatial anchors (built 2026-12-09)

| File | Role |
|---|---|
| `guidance/flow.ts` | Point tracker from `claude/perception-signals-cbde5b`, unchanged (Shi–Tomasi points, pyramidal Lucas–Kanade, forward–backward check). |
| `guidance/anchors.ts` | `AnchorTracker`: keeps 10 s of 160×120 grey samples; `seed(id, box, capturedAt)` starts on the frame Gemini analysed and catches up to now; each sample moves anchors by the median motion of their points (outliers dropped, scale from point spread); lost below 4 points or 30 % of the seeded ones, or when it leaves the picture. No local re-acquisition: the next answer re-seeds. |
| `guidance/useAnchors.ts` | Samples the preview ~10×/s into the tracker. |
| `layout.ts` `follow` / `resolveScene` | Any primitive with `anchor` moves and scales with its anchor's box, and is left out while the anchor is lost. |
| `LiveGuide.tsx` | Notes `performance.now()` when the analysed frame is captured; each answer re-seeds one anchor per highlighted object. A tracked box follows its part; a box with nothing to follow keeps the old rule (shown only while the picture is unchanged). |

**Measured offline** (recorded clips at ~7.5 samples/s, Gemini delay simulated as 2.5 s, anchors
held 3 s; reference = MediaPipe landmarks for hands, Gemini Flash Lite boxes for objects; error =
how far the anchor's movement differs from the reference's, % of frame width):

| Case | Shown | Error median / p90 | Box left in place (today without tracking) |
|---|---|---|---|
| Hand, clip 2 (slow) | 95 % | 0.3 / 2.2 | 1.2 / 3.2 |
| Thumb tip, clip 2 | 87 % | 0.3 / 1.0 | 1.1 / 4.2 |
| Index tip, clip 2 | 63 % | 0.5 / 1.0 | 1.3 / 7.8 |
| Hand, clip 1 (fast entry, 16 s) | 57 % | 0.7 / 3.6 | 24.5 / 26.0 |
| Index tip, clip 1 | 0 % (always lost) | – | 28.8 / 30.3 |
| Desk objects, moving camera, after 3 s | 100 % (0 lost of 126) | 0.4 / 1.5, overlap 0.95 | 0.8 / 3.6, overlap 0.91 |
| Desk objects, after 6 s | 100 % (0 lost of 123) | 0.4 / 1.4, overlap 0.95 | 1.6 / 6.2, overlap 0.84 |

Cost (Node): 1–1.5 ms per sample (p99 10 ms); catching up 2.5 s after an answer: 20–40 ms.

**Reading:**
- Rigid objects with a moving camera: anchors hold and stay accurate. This is the main use case
  (assembly parts) and meets the Phase 3 target (error < 10 % of width).
- Hands: accurate while shown, but a fingertip on a fast or bending finger is often lost, and is
  then hidden rather than drawn in the wrong place (the safety rule). The finger demo will show
  finger graphics mainly while the hand is fairly still: right before and after each action.
- Points are never replenished, so an anchor fades after roughly 10–20 s of motion; every Gemini
  answer re-seeds it.

**Checked in the browser** (`/dev/guidance?video=…`, a recorded desk clip): drag a box, and the
box, marker and arrow follow the kettle while the camera pans; confidence falls 0.90 → 0.40 and the
graphics disappear when it is lost. **Not checked:** the task page with a live camera and real
Gemini answers.

## 12. Phase 4: proactive guidance (built 2026-12-09)

**Contract (additive, same request, no extra call).** `perceptionModelSchema.guide` (optional):
`target` (part name), `point`, `box2d`, `motion` (`RAISE LOWER MOVE PUSH PULL PRESS ROTATE_CW
ROTATE_CCW NONE`), `goal`. The prompt (`observe-v4`) asks for it only while the step's result is not
reached, and for null when unsure ("no guide is better than a wrong one"). Live gets it through the
same `report_observation` schema.

**Server (`decide()`, pure).** `ObservationResult.guide` is kept only when the candidate phase is
NOT_STARTED or IN_PROGRESS (never while a mistake or readiness is being confirmed), the box is valid,
and its centre lies inside one of the step's object boxes (10 % margin). A point on or outside the
box edge is replaced by the box centre. Phases, confirmations, verification and progression are
unchanged.

**Client (`guidance/rules.ts`, pure).** In progress / not started: the target region plus the motion
(arrow to the goal, or one box height up/down for raise/lower; rotation; press marker), shown only
when **two consecutive looks agree** on the part (same name, points ≤ 150 apart); otherwise the
step's objects as before. Ready: objects in green and "press Check my step". Unsure: only a badge
saying what to show. Mistake: unchanged until Phase 5. LiveGuide seeds an anchor for the target, so
the graphics follow it (Phase 3); untracked graphics keep the show-while-unchanged rule.

**Checked with real Gemini (Live; Flash Lite was refusing calls with "rate limit or quota" at the
time), app instruction and tool, recorded frames:**

| Case | Result |
|---|---|
| Desk, "put the mug in front of the container" (3 frames) | Box on the mug, arrow towards the container, same answer each look: correct. |
| Fingers, "raise the middle finger", run 1 | Box over all folded fingers, point copied from a box corner (now replaced by the centre). |
| Fingers, run 2 | **Box on the face, copied unchanged across 4 frames**: the two-look rule alone would have drawn it. Now dropped by the on-object check. |
| Fingers, run 3 | Box in the air beside the index finger (passes the on-object check; one look only, so not drawn). Live also called the raised middle finger "ring finger", a false mistake (pre-existing Live identity problem; the guide was correctly withheld). |

**Reading:** the pipeline works end to end and the object case is right. Live's finger-level
guidance is not reliable: it repeats earlier coordinates and confuses fingers. The safety gates stop
the cases seen, but a wrong box that Live repeats on a large hand box would still be drawn.

**Open before relying on it:**
- Repeat the check with Flash Lite (the default observer), the observer the demo uses.
- Run it on a real assembly task.
- If fingers stay unreliable, show only the step's objects for hand tasks, or reconsider the
  optional hand locator (S6).

## 13. Phase 5: visual correction (built 2026-12-09)

**Contract.** The model's `mistake` gains an optional `where` in the same format as `guide` (wrong
part, point, box, the fixing motion, goal); both now share one schema (`spatialPartModelSchema` /
`spatialPartSchema`). Prompt `observe-v5`.

**Server.** `ObservationResult.mistake.where` is set only on a confirmed MISTAKE (decide()'s existing
streak), only for a model-reported mistake (a violated criterion has no place), and with the same
drawable/on-object checks as the guide.

**Client.** MISTAKE: the wrong part in red with the fixing movement (arrow, rotation or press), tied
to its own tracked anchor; without a location, the objects as before. When the mistake is corrected
the phase changes and the red graphics disappear with it (Scenario E needs no extra rule); the
guide for the step returns once two looks agree again.

**Checked with real Gemini Live (recorded frames, app instruction and tool):**

| Case | Result |
|---|---|
| Fingers: "raise only the index finger", middle finger also up (Scenario D) | Confirmed on the 2nd look as KNOWN; red box on the middle finger (correct finger), arrow down ("lower"). Same box repeated on later looks while the hand stayed still. |
| Desk: "mug left of the container", mug right of the bottle (listed mistake) | Confirmed on the 2nd look; red box on the mug ("move", no goal, so no arrow). Correct. |
| Desk: "kettle 30 cm from the bottle" | No mistake: Live judged the distance as already enough (plausible from the picture). |

Flash Lite (the default observer) is still unchecked for Phases 4–5: its daily free quota was
exhausted at the time.

## 14. Flash Lite recheck of Phases 4–5 (2026-12-09)

Same frames, app prompt `observe-v5`, real `decide()`, Flash Lite (the default observer); every
result drawn and checked by eye. Latency 1.6–8.8 s per look (mostly 2.5–4 s).

| Case | Result |
|---|---|
| Fingers, "raise the middle finger" (6 looks) | Guide on the first look only (box loose over the folded fingers, never confirmed); then it correctly saw the middle finger raised and went IN_PROGRESS → READY. **No stale guide**, unlike Live. |
| Desk, "mug in front of the container" (3 looks) | Box on the mug every look, arrow to the container, points within 150: confirmed and drawn. Correct. |
| Fingers, "raise only the index", middle also up | Confirmed MISTAKE on the 2nd look; red box on the middle finger each look (re-located, not copied), "lower". Correct. |
| Desk, "kettle 30 cm from the bottle" | Ready, no mistake (same as Live). |
| Desk, "mug left of the container" (mug is on the right) | **Wrong state**: said the mug is already left and went READY. A state error, not a guidance error; the formal check still owns approval. |

**Reading:** Flash Lite is better than Live for guidance here: correct finger state, fresh boxes
each look, and both correct mistake locations. The remaining risk is state judgment (left/right
relations), which spatial guidance does not change.

## 15. Phase 7: live camera run 1 (2026-12-09, Flash Lite observer)

Full five-step finger task on the real camera, ~6 min, 29 Gemini requests (22 observe, 7 verify).

| Check | Result |
|---|---|
| Workflow end to end | 5/5 steps approved; verify rejected 2 wrong hands (ring step: little finger up instead; little step: index folded) and approved after correction. |
| Readiness | Every step reached "Looks done" on the 2nd agreeing look. |
| Hand out of view | UNCERTAIN twice, "Please bring your hand into view" (graphics hidden). |
| False mistake | Once (ring "still folded" during the action), held back by the confirmation rule. |
| Observer missed the wrong hands | In both cases verify caught, the observer said READY (wrong-finger identity), so **Scenario D never fired**. |
| Proactive guide (B) | Never NOT_STARTED: each next finger was raised before two looks, so no guide could be confirmed. |
| Latency | Looks 2.3–6 s typical; one network retry 36 s, one 17 s; verify 5–36 s. |

The log did not record the guide or the wrong-part location, so the drawn graphics cannot be
checked from it; the observe log line now includes them (`guide …`, `wrong …`) for run 2.

**Run 2 needs:** pause ~10 s with the fist still before each finger (Scenario B), and hold a
clearly wrong finger for ~10 s (D), then lower it (E).

## 16. Timely guidance (built 2026-12-09, after live run 1)

Run 1 showed no arrows: every guide waited for two agreeing looks of the unfinished step (~10 s),
the person was faster, and the wrong fingers were never flagged. Changes (no extra model, no change
to decisions, verification or progression):

| Rule | Behaviour |
|---|---|
| START look | The first look of every step (and after the camera opens) is taken as soon as the scene is still, after the short gap (2 s), instead of waiting for a change or the periodic timer. |
| Guide certainty | The guide carries `certainty` (prompt `observe-v6`): CLEAR only if the part cannot be confused with a similar neighbour; POSSIBLE for one of several similar parts side by side (fingers, a row of screws) or partly hidden. Missing = POSSIBLE. |
| Provisional guide | Drawn after one look only when CLEAR **and** its anchor is tracked; POSSIBLE keeps the two-look rule. |
| Follow-up look | A new unconfirmed guide gets one CONFIRM look after the short gap (never chained), so a two-look guide appears ~2–4 s after the first. |
| Fade | A tracked graphic fades as its tracked points drop from 60 % to the 30 % loss threshold, then disappears; nothing stays after tracking is lost. |
| Mistake marker | Unchanged: two-look confirmation. |

**Browser check, recorded finger clip as the camera:**

| Observer | Controlled by | Result |
|---|---|---|
| Flash Lite (`/observe`) | `[observe]` lines, trigger START first | START look on camera open; thumb guide CLEAR (provisional), follow-up CONFIRM ~6 s later (answers took 2–12.6 s). |
| Live hybrid (`?observer=live`) | `[live-observe] mode=live`; no `/observe` fallback was used | START 1.4 s; thumb guide POSSIBLE, CONFIRM 2 s later agreed, arrow drawn ~10 s after the camera opened; later a confirmed red "index finger: lower" box on the raised index finger. Reports 0.05–2.9 s. |

Not checked: the START look after a real step approval (unit-tested), and a person-driven run.

## 17. Wrong-finger recognition (separate from rendering and tracking)

The two hands "Check my step" rejected in run 1, sent to Flash Lite with the app's prompt (frames
resized like the heartbeat's):

| Photo (by eye) | Flash Lite, repeated |
|---|---|
| Ring step: ring folded, little finger up | "ring and little folded" / "ring up, little folded": never the actual fingers; different answers for the same picture. |
| Little step: looks like all five up (verify said index folded) | "all five extended" ×3. By eye this may be a verify false rejection; not conclusive. |

Reading: the observer counts raised fingers about right but assigns them to the fingers the
sequence expects (expectation bias), and is inconsistent on one picture. This is perception, not
the overlay. Options, not built: ask for each finger in order with its state before the verdict,
send a larger crop of the hand, or the optional hand locator (MediaPipe identified 8/10, S6).

## 18. Phase 7: live camera run 2 (2026-12-09, Flash Lite observer)

All five steps approved. From the API log:

| Finding | Detail |
|---|---|
| START look per step | Fired on every step, also after a real approval, but 15-20 s after it: looks paused while the new step's instruction was read aloud (speech guard up to 3 s + 90 ms per character). |
| Guides | Index and little finger: three agreeing `RAISE` guides each. Guides for the wrong finger (ring during middle, little during ring) were dropped by the on-object check. |
| Certainty | Gemini rated both finger guides `CLEAR`, against the prompt, so the provisional one-look arrow applied to fingers. Its self-rating is not reliable; a generic app-side rule (two looks when several similar parts are visible) is still open. |
| Red marker | Not exercised: the only mistake (all fingers up at the thumb step) came as PREMATURE then UNEXPECTED, which do not agree, with no location. Working as designed. |
| Gemini | 2-30 s answers, several "temporarily unavailable" / network failures; one verify fell back to Flash Lite. |

Fix (built after run 2): a step's first look no longer waits for speech (`heartbeat.ts`; other pause
reasons still hold it), and a step's first spoken advice queues behind the instruction instead of
cutting it off (`LiveGuide.tsx`). Later looks still pause while speech plays (H6).

## 19. Model comparison and parent tracking (2026-12-09, after run 2)

Run 2 failed visually: wrong fingers read as correct, no red marker, arrows almost never drawn.
Tested on the five run 2 check photos (one per pose, ground truth checked by eye). Scripts and
photos stay in the session scratchpad; nothing was committed and the architecture is unchanged.

**Recognition, evidence-first prompt** (no step, no expected result, no memory; each finger's
evidence, then EXTENDED / FOLDED / UNSURE; similar parts identified by order from a distinctive one):

| Model | Finger states right | Newly raised (wrong) finger seen |
|---|---|---|
| Flash Lite (2 runs) | 50/50 | 8/8 |
| Flash (1 run) | 25/25 | 4/4 |
| Live (2 runs) | 40/50 (5 wrong, 5 unsure) | 6/8 |

Same photos with the current observe prompt (ring finger raised on the middle step): "correct" 4/4;
cropped to the hand: 6/6. The failure is the prompt (expected result, previous step and the model's
own last description in the context), not the model or the resolution.

**Evidence-first + the step's conditions in one call** (Flash Lite, 9 cases x 2): 17/18 verdicts
right; the miss was the hardest case (ring raised on the middle step), where the conditions pulled
the part list back toward the expected pose. Parts without the conditions got that case right every time.

**Parent-object tracking** (anchor seeded on the hand's box, the part moves with it, offset scaled
by the hand's size; MediaPipe landmarks as ground truth, 2.5 s answer delay):

| Clip | Part | Seeds refused | Shown | Error median / p90 (% width) |
|---|---|---|---|---|
| clip1 | index direct / via hand | 3/3 / 0/3 | 0% / 57% | - / 2.6, 8.3 |
| clip1 | ring direct / via hand | 2/3 / 0/3 | 32% / 57% | 1.8, 2.1 / 1.5, 8.7 |
| clip2 | index direct / via hand | 11/31 / 0/31 | 63% / 95% | 0.5, 1.0 / 0.5, 5.5 |
| clip2 | ring direct / via hand | 10/31 / 0/31 | 66% / 95% | 0.5, 1.9 / 0.4, 2.3 |

Via the parent the part is never refused and is shown far more often at the same median error; the
p90 grows when the part itself moves relative to the parent (the action), so its graphic should hide
once the part moves and wait for the next look.

## 20. Two-stage look and parent anchors (built 2026-12-09, from §19)

**Look = two Gemini calls (Flash Lite, `analyse.ts`):**
1. *Part report* (image, `PARTS_SYSTEM_INSTRUCTION`): the frame and earlier keyframes with the
   required object names only - no instruction, expected result, reference images or earlier
   description. Each part of each object: evidence first, then state, `sure`, point and box.
   Similar parts are identified by order from a distinctive one; a part only partly in a state is not in it.
2. *Judge* (text only, `JUDGE_SYSTEM_INSTRUCTION`): the step, criteria, mistakes and the previous
   part states, judged from the report alone; a part not reported or not sure is NOT_VISIBLE.
   Targets are named, never placed: `mergeLook` takes boxes and points from stage 1. A target is
   CLEAR only when it is a whole object or its object's only reported part.

The merged answer is the old `PerceptionModelOutput`, so decide(), verification, progression and the
client contract are unchanged. `observedState` (and the memory sent back next look) is now the part
states, not the model's prose, so a wrong description can no longer lock itself in.

Stage 2 is cached by step, the states in report order, change and visibility: an unchanged scene
costs one call per look. Clip replay: 1.33 calls per look (1.94 before the state-order key).

A mistake located on a part is confirmed by two looks naming the same part (`PART:<target>` streak)
even when the label changes (KNOWN / PREMATURE / UNEXPECTED alternate between looks); still two looks.

**Parent anchors (`anchors.ts seedWithin`, `rules.ts parentFor`):** the guide and red marker sit on
the smallest tracked object holding the part's centre and move and scale with it. A part is refused
or dropped when its 8x8 patch differs by more than 0.12 from the analysed frame (it moved during
Gemini's delay, or since). Clips: index finger shown 91% vs 63% direct, p90 error 3.0% width.

**Results:**

| Check | Result |
|---|---|
| Run 2 photos, 13 cases x 2 (pass / wrong finger / not yet) | 26/26: wrong finger flagged on the right finger; not-yet guide on the right finger |
| Clip 2 replay, thumb step, 15 looks | thumb RAISE guide while folded; ready when raised; raised index -> red "index finger LOWER" confirmed on the 2nd look and held |
| Browser, clip 2 as camera | thumb "raise" box and arrow drawn on the folded thumb |
| Latency | median 3.4 s per look (two calls), max 6.1 s |

Open: Flash Lite's per-minute limit was hit once in the browser run before the cache (looks every
3-5 s, two calls each); a daily cap of 500 calls is about 375 looks at 1.33 calls. Two wrong parts
at once alternate targets and do not confirm. The Live observer still uses the single-call prompt
(40/50 in §19); its `/observe` fallback uses the two-stage look. A person-driven run is next.

## 21. Run 3, marker priority, and Live + evidence-first (2026-12-09)

**Run 3 (person, Flash Lite two-stage):** thumb and index approved, stopped on the middle step.
Part states followed the real hand (ring raised early, thumb folded back, index dropped); index
and middle guides proposed; one red marker confirmed (ring finger, "Fold the ring finger").
With two wrong parts at once the marker alternated (thumb / ring, 5 looks) and never confirmed.
Gemini was degraded: about 25 failed requests (503 / unreachable), looks 3-31 s (typ. 6 s).

**Fix (33dc850):** the judge checks every reported part (OK / TODO / WRONG) before the criteria;
the marker goes on the WRONG part first by name. Two-wrong photo: same part 3/4 looks; the fourth
was a stage-1 misread (fingers shifted by one), which the two-look rule filters.

**Live as stage 1 (measured, run 2 photos, evidence-first prompt, 2 x 5 each):**

| Live setting | Finger states right | Report latency |
|---|---|---|
| default media resolution | 40/50 (5 wrong, 5 unsure) | 1.0-2.7 s |
| `MEDIA_RESOLUTION_HIGH` | 47/50 (ring finger raised read as folded, 2/2) | 1.1-3.4 s, typ. 1.4 s |

Flash Lite stage 1 on the same photos: 50/50, about 2.4 s; judge (text) 0.9-1.5 s or 0 when cached.

**Simplest combination (not built):** the Live session reports parts instead of a judged
observation - `PARTS_SYSTEM_INSTRUCTION` + a `report_parts` tool from `partsReportSchema`, high
media resolution, required object names only as context. The server's `/live/report` runs the
same text judge and `mergeLook` as `/observe`, then decide(). Optionally, CONFIRM and PERIODIC
looks go to `/observe` (Flash Lite two-stage), so every confirmed marker or "looks done" includes one
Flash Lite reading. Tracking, verification, approval and progression are untouched.

| | Today (Flash Lite two-stage) | Live stage 1 + judge | + Flash Lite confirms |
|---|---|---|---|
| Look latency | ~3.4 s (6 s when Gemini degraded) | ~1.4 s cached, ~2.6 s judged | first arrow ~1.5-2.6 s; confirm ~3.4 s |
| Flash Lite calls per look | 1.33 | ~0.33 (judge only, uncached) | ~0.6 |
| Recognition | 50/50 | 47/50, misses some adjacent parts | Live first, Flash Lite confirms |

Limits: Live's misses are on adjacent similar parts - the case that matters; a consistent miss
proposes nothing, so no confirm look is triggered (the PERIODIC look is the safety net). The Live
session keeps earlier frames in its context, so the bias risk is lower than before (no step text) but
not zero. Live is a preview model with ephemeral tokens and reconnects; measured on stills, not
streamed camera video.

## 22. Live + Flash Lite build, and the Arduino Nano video (2026-12-09)

**Build (7703031):** the Live session is stage 1 only (objects to look for, part report, high media
resolution); `/live/report` runs the same cached text judge as `/observe`. In live mode, Flash Lite
(`/observe`) answers the second look of a mistake or "looks done", and at least one look every 15 s.

**Test setup:** the manual (`Arduino_Nano_Illustrated_Manual.pdf`, Nano + A4988 + stepper wiring)
was ingested in 36 s into 9 steps, but the video is a different task: a screen recording of a 3D app
placing a Nano's 11 parts from a tray. A task with those 11 placements was written by hand. The app ran
in headless Chrome (the browser pane throttles an idle page and paused the video) with the video as the
camera at natural speed, voice simulated at about 14 characters a second, and "Check my step" tapped as
soon as "Looks done" was shown. Parts go on the board from about 35 s (chip) to 96 s, 2-10 s apart.

| Run | Change | Result |
|---|---|---|
| 1 | as built | Step 1 never ready: reports said "present / attached", never where; guide "move" drawn on the chip already on the board |
| 2 | placement state in the part report | Step 1 approved (Looks done 76 s, approved 85 s) but a false mistake ("back in the tray", taken from the previous observation) reset it twice: ~40 s late |
| 3 | judge without the previous observation | Step 1 approved 8.5 s after the chip went on (verify rejected an early "looks done" from the intro's finished board, then approved). Step 2: Live saw the resonator on the board; Flash Lite never did (a few pixels), so "looks done" was never confirmed |
| 4 | looks during speech, check fallback | not measured: Flash Lite's daily quota ran out (every call 429) |
| 5 | same, new API key | 2 steps approved in the 2 min video. Step 1: chip on ~35 s, Live ready 38.6 s, Flash Lite confirmed 54.8 s ("Looks done", ~20 s after), approved 61.6 s. Step 2 (resonator already on): Live saw it, Flash Lite did not; a Flash Lite check failed (Gemini 503), Live answered, "Looks done" 106.6 s, verify (Flash, 1280 px) approved 114.6 s |

Measured delays: Live report 2.1-3.2 s + judge 1.6-2.9 s (0 when cached); Flash Lite look (two calls)
3-12 s, typically 5 s; verify (Flash) 6-10 s; looks paused 5-11 s while a step instruction was read out
(fixed in 5ffe1d2; run 5: no look waited for speech). Gemini returned 503 on 6 of ~25 Flash
Lite calls in run 5; the check fallback kept guidance going. A guide with no movement ("parts tray
NONE") is now dropped.

**Findings:**
- Chip-sized parts: recognised, placed and verified correctly, including rejecting a premature check.
- Parts a few pixels wide in the camera frame (resonator, LEDs, button): Flash Lite answers "not
  visible" (no guess), at 640 and 960 px alike. A full-resolution crop of the board showed them and the
  look got the resonator right in 1 of 2 (two more calls failed); not built. On a real camera the app
  already asks the person to move closer.
- Tracking and mistake markers were not exercised: the 3D scene is static and the video has no
  wrong placements.
- Free-tier quota is the limiting resource: four full runs plus probes used Flash Lite's 500/day. Every
  look and every Live judgement uses Flash Lite, so a demo needs billing or a separate judge quota.
