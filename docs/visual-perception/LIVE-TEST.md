# Live test: sequential finger raising in the web app (GL-TEST-01)

An end-to-end check of observation, guidance, formal verification and progression through the real
app, with a camera, on the development stack (Postgres, development only: see ARCHITECTURE §2).
The photo test in [README.md](README.md) is the offline counterpart; this one needs no photos.

## What runs where

| Part | How | Gemini |
|---|---|---|
| Directional guidance ("Step 2 of 5: Raise the index finger…") | Workflow text (step title + instruction, task description for the start position) | none |
| Change detection, still-hand wait, darkness/blur check | In the browser, on 32×24 grey thumbnails | none |
| Observation: what fingers are up, recognised action, mistake, unclear view | `POST /api/attempts/:id/observe`, advisory, stores nothing | flash-lite, 1 request |
| Formal check: "Check my step" takes a photo, saves it as the step's proof, verifies | `POST /media` → submission → `POST /api/attempts/:id/verify` | 3.5-flash, 1 request |
| Progress and completion | Backend only, on APPROVED | none |

### When the browser asks Gemini to look (hybrid heartbeat)

General, not tuned for fingers ([schedule.ts](../../apps/web/src/components/live/schedule.ts),
[change.ts](../../apps/web/src/components/live/change.ts)). Change detection only saves requests;
Gemini does all recognition. Every look is logged with its reason (`[observe] CHANGE …`).

| Reason | When | Why |
|---|---|---|
| `CHANGE` | The picture really changed since the last look and settled for 1.2 s (movement = mean grey change, or ≥3% of pixels changing strongly between samples: a finger moving, not hand tremor). Right after an action ends, after only 2 s instead of 5 s (priority) | Fast reaction. 64×48 grey thumbnails compared at the best shift of up to 3 px with brightness evened out, and a pixel counts only if nothing in its 3×3 neighbourhood matches (sub-pixel edge shifts of a hand-held camera ignored): >0.25% changed = new state. One small part (a finger, a screw) added, removed or swapped counts. See [PERCEPTION-EVALUATION.md](PERCEPTION-EVALUATION.md) |
| `CONFIRM` | A mistake was seen but not confirmed yet: after the 5 s gap, moving or not | Corrections need confirmation; no change is required for the second look, and it does not wait for the slower moving pace (a correction comes about 5 s plus one answer later) |
| `PERIODIC` | No look for 20 s | Subtle or gradual changes the detector misses. The wait doubles while answers repeat (40, 80 s, capped at `MAX_PERIODIC_MS`, default 120 s, never below the first interval); any new answer resets it. Not while "Looks done" (waits for the check) |
| `MOVING` | The scene keeps moving: at most one look every 15 s, first sharp frame | Long continuous actions are not ignored. A mistake seen in a moving frame needs one more look before it is said |
| `MANUAL` | "Look now" | The person asks |

All triggers share one gate: at least 5 s between the starts of two automatic looks (2 s for a priority look), one look at a time (claimed
before the frame is even encoded, so "Look now" and a timer tick cannot overlap), no look while a step is being checked (the API refuses one
without spending a request); blurred or dark frames are skipped. While a look is in flight or held back, up to 4 keyframes of the action (when the scene settles after movement, or every 1.5 s while it moves) are kept and sent with the next look as earlier frames (`NEXT_PUBLIC_OBSERVE_HISTORY`, see [HEARTBEAT-EVIDENCE.md](HEARTBEAT-EVIDENCE.md)). Settings: `NEXT_PUBLIC_OBSERVE_*` in
`apps/web/.env.development` (0 turns periodic or moving looks off) and `OBSERVE_CONFIRMATIONS` in
the API (1 for the still-hand finger test; 2 is safer for cluttered real tasks). Tests:
`apps/web` `npx vitest run`, `apps/api` `src/perception/decide.spec.ts`.

The loop lives in `apps/web/src/components/live/heartbeat.ts` (guide 04 H1–H7 in
`heartbeat.test.ts`, fake timers, no Gemini). A failed look backs off (6 s, 12 s, then 15 s); a 409
reloads the attempt; being signed out pauses watching; the request budget (429) stops it. Looking
also pauses while the voice speaks and while the tab is hidden, and a step change or a check drops
any answer still on its way.

### Voice and boxes

- **Voice** (switch in the panel, remembered on the device): says the step instruction, corrections,
  "Can't see it clearly" requests, "Looks done", "Step n done" and "Task complete". Everything said
  is also on screen. A correction interrupts; the same line is not repeated within 20 s.
- **Boxes** with labels show only while the live picture still matches the frame they were found
  in; they disappear when the hand moves or the scene changes, on a new step and during a check.
  Only the video is mirrored (front camera), so labels stay readable.

## Request budget (20)

Uncomment in `apps/api/.env.development` (committed commented out, so normal development has no limit): `GEMINI_CALL_BUDGET=20`, `GEMINI_VERIFY_RESERVE=7`, `OBSERVE_CONFIRMATIONS=1`.
Every request counts (retries, repairs, fallbacks) and each failed one is logged with its reason.
`GEMINI_BUDGET_ALREADY_USED` carries the count over an API restart. Observation stops when 7 are left, so all five
steps can still be checked, plus two retakes. When the budget is used up, the API answers 429 and
nothing is approved. The count is in memory: it starts again when the API restarts
(`GET /api/ai/usage`; shown in the app; each request is logged as `[budget]`).

Typical run: about 1–2 observations per step plus 5 checks, about 12–15 requests.

## Setup (done once)

The workflow was published from `finger-cases.json` with no Gemini call:

    cd apps/api
    node --env-file=.env.development scripts/load-test-workflow.mjs --cases ../../docs/visual-perception/finger-cases.json

## Run the test

1. Postgres (port 5433) and storage (port 8333) running, and the dev servers: `npx -y pnpm@12.18.0 dev` from the repo root (API on 4000, web on 3000).
2. Open http://localhost:3000 and sign in as the demo intern (`intern@guidelens.local`, seed password).
3. Open **Sequential finger raising (GL-TEST-01)**, then **Start task** and **Turn on camera** (allow the camera).
4. Make a closed fist, palm to the camera, whole hand in view, good light.
5. Raise the thumb and hold still. Read "I see" and "Action since last look". When it says
   **Looks done**, tap **Check my step**. On approval the next instruction appears.
6. **Wrong-finger script** (step 2, "Raise the index finger"): from thumb only, raise the **middle**
   finger instead of the index and hold still. Expect the phase **Mistake** and a correction such as
   "Lower your middle finger and raise your index finger". Then fold the middle finger, raise the
   index, hold still: expect **Corrected** and **Looks done**. Tap **Check my step**: approved.
   Optional on step 4: lower the thumb, hold still, expect a correction, raise it again.
7. Continue to the little finger. After the fifth approval: **Task complete**.
8. Voice and boxes: with voice on, each instruction and the correction in step 6 is spoken once;
   move your hand after a look and the boxes vanish until the next look.

### Result of the first run (2026-12-07, before the fixes)

5/5 approved, task completed, 17 requests (11 observations, 6 checks), no fallbacks. Every finger
state was named correctly; "index finger extended" was recognised as the action; step 5 was
correctly rejected (little finger folded, ring finger dropped) and approved on the retake.
Observations 2.3–9.0 s, checks 5.0–8.1 s. 8 requests were wasted: looks during a check (3), looks
at an unchanged pose after hand drift (4–5), and silent retries. All three are fixed above.

Restart the API before a new run to reset the budget.

## Limits

- Boxes only (no arrows). Voice is the browser's built-in speech (English); Gemini Live is not wired yet.
- A finger raised and lowered between two looks is not seen (state changes, not motion).
- The thresholds for movement and change were not tuned on a real camera yet.
- Single API instance: the budget and the in-flight locks are per process.
