# Physical validation backlog

Use an isolated enhancement task and local database. Start with Webcam + Chromium on the laptop and automatic Watching paused. Record branch SHA, observer mode and configured model, attempt and step, provider counters before and after each case, cue text and speech, and outcomes with media timestamps. Keep recordings and derived frames out of Git. Use permitted content and confirm the account's data handling before any camera evidence is sent.

## 1. Complete the live camera-cover check

**Setup** Fresh hand-pose rehearsal task, laptop webcam and an opaque cover. Keep the verification reserve of eight intact. Check that the app has observation capacity before starting. Allocate up to 12 observation requests for this group, including retries. While two-stage observation commonly takes two requests per completed look, call counts may differ if a stage fails or a judgment is reused. Stop at the cap, on repeat provider failure, or after any false correction or advancement.

| Run | Action and expected result | Pass and cost |
| --- | --- | --- |
| 1A | With Watching paused, hold only the index finger up with thumb folded. Use manual looks until **Fix this** appears. Leave the pose unchanged, fully cover the lens, then request one look. | **Too dark** or equivalent local visibility hint, zero additional provider dispatches, no “That’s fixed” text or speech and the same persisted step. Establishing the mistake may take two or three looks, about 4–6 requests. The covered look should cost zero. |
| 1B | Keep the mistake active and uncover only enough for the camera to pass the local darkness filter while the relevant hand view remains hidden. Request one look. | A completed provider observation indicates uncertainty or asks for a clearer view. No correction confirmation and no advancement. About 1–2 requests. If the local filter blocks the view, record a local-path result and adjust once if capacity remains. A budget stop is inconclusive. |
| 1C | Uncover the lens and clearly show the correct thumb without raising the index finger. | A visible correction can be acknowledged after eligible confirming observations. The step stays put through observation. Plan 1–2 looks, about 2–4 requests. Stop without using **Check my step**. |

A historical real black-photo verification held, and the real two-step primary pass completed independently. The simulated browser test passed local cover and correction safeguards. The final real observation run reached its local observation cutoff, so 1A and 1B remain pending. See [readiness](../demo/readiness.md) and the [autonomous checkpoint](../AUTONOMOUS-PHASE.md).

## 2. Capture the recorded baseline

**Setup** Phone or laptop on a stand, a small ring or washer and a lookalike, an unpowered tabletop assembly, and an optional calibration mark outside the detector crop. Label whether a case refers to a physical ring or a finger. Agree on the step and what makes it visibly verifiable. Capture originals with presentation timestamps. Use fixed camera and diffuse light first. Each list item can be captured without the app or Gemini.

1. Record a correct complete task, then a separate performance with a similar but wrong part. Include a missing part and the same target at wide and close distances. Label first visibility, target box, native pixel width, physical verdict and visibility verdict.
2. On the same setup, capture camera-only motion, object-only motion, both, and neither. Occlude and reveal the same object, then repeat with two lookalikes. Record identity, occlusion boundaries and the expected stationary alignment. Never force identity labels when the recorded evidence makes them unknowable.
3. Record a second independent performance when practical. The evaluator assigns splits by full performance and freezes scoring before candidate results. Keep the annotation sidecars with their corresponding media if the old clips are recovered.

**Pass** A selected clip has usable chronological frames, independent labels, valid evidence windows, and a matched manifest. Record decode and scheduler results separately from rendered cues and model responses. Acquisition and synthetic scheduler replay consume zero Gemini requests. Freeze a separate model-call allowance after inventorying the eligible frames. For budgeting, one two-stage observation can cost up to two scheduled requests before fallback and retry allowances, and a verification photo normally costs one primary attempt before retries. Start with matched current-size and higher-resolution frames. Add a native crop comparison only after the full-frame result is measured. [Paired experiment protocol](vision-comparisons.md)

## 3. Recheck fresh verification if needed for the demo

After the cover group, use a fresh rehearsal attempt to check the branch's current build with one incorrect or ambiguous photo followed by a clear valid photo. Confirm the persisted current step after each. A hold stays pending; only a valid primary pass advances. Budget two primary verification requests plus permitted retries, within the reserved capacity. Review the automated fallback and replaced-proof regressions from `89ddacb` alongside the live result. Reserve this block for the final demo rehearsal, or for a change to the verification path that needs physical confirmation.
