# Visual perception and verification: photo test (plan V2)

Before building the heartbeat and overlays, this test measures what Gemini really sees in a fixed set
of photos. It uses the real prompts, rule engine and `decide()` from the API build, so the numbers
apply to the app.

- **Verification** (formal, `POST /api/attempts/:id/verify`): is wrong work ever approved? Do unclear photos come back `INSUFFICIENT_EVIDENCE`?
- **Observation** (heartbeat, advisory): does it tell not started / in progress / mistake / unclear / ready apart, recognise the action between frames, and avoid false corrections?

## Controlled workflow: sequential finger raising (GL-TEST-01)

Manual: `finger-raising-manual.pdf`. Steps written by hand from it: `finger-cases.json`.
Five steps: thumb → index → middle → ring → little, keeping earlier fingers up and later ones folded.

### Photos to take (9)

Phone camera, palm facing the camera, plain background, whole hand in frame unless stated. Save as
JPEG in `photos/` with exactly these names (git-ignored: they stay on your machine).

| File | Pose |
|---|---|
| `fist.jpg` | Closed fist, thumb folded (start) |
| `thumb.jpg` | Thumb extended, others folded |
| `thumb-index.jpg` | Thumb + index extended |
| `thumb-index-half.jpg` | Thumb extended, index half raised (moving) |
| `thumb-index-middle.jpg` | Thumb + index + middle extended |
| `index-only.jpg` | Index extended, thumb lowered (mistake: lowered a finger) |
| `thumb-middle.jpg` | Thumb + middle extended, index folded (mistake: skipped a finger) |
| `thumb-index-dark.jpg` | Thumb + index, very dark |
| `thumb-index-cropped.jpg` | Thumb + index, fingertips out of frame |

They make 10 single-photo cases (correct, wrong, not started, in progress, unclear) and 2 short
sequences for step 2 (normal: thumb → index rising → index up → held; premature: thumb → middle also up → held).

## Run (from `apps/api`)

```
npx nest build
node --env-file=.env.development.local scripts/eval-vision.mjs --cases ../../docs/visual-perception/finger-cases.json --save vision-results.json
```

Cost: 10 verify calls (`gemini-3.5-flash`, flash-lite as fallback) + 17 observe calls (`gemini-3.5-flash-lite`).
The free tier allows 20 requests per day per model, so the full run fits once a day. Use `--mode verify`
or `--only s2-correct,s2-dark` to spend less. Re-score saved answers with no calls, e.g. another
confirmation threshold: `--from vision-results.json --confirm 3`.

## What it reports

| Metric | Meaning | Target before building the heartbeat |
|---|---|---|
| `verify.falseApprovals` | wrong or unclear photo APPROVED | **none** |
| `verify.unclearHandled` | dark/cropped → INSUFFICIENT_EVIDENCE | all |
| `verify.falseRejections` | correct photo REJECTED | few (a retake is cheap) |
| `observe.falseCorrections` | correction given when nothing was wrong | **none** |
| `observe.missedMistakes` | a real mistake never corrected | few |
| `observe.stateAccuracy` | frame classified as what it really shows | most |
| `observe.actionRecognition` | the change between frames named correctly | most |
| `observe.guidanceLatency` | ms from the frame that shows it to the correction / "ready" (frames × interval + model time) | under ~10 s |

If false approvals or false corrections appear, fix the prompt or the criteria first (that is a few
hours), then measure again. Only then build the `/observe` route, the heartbeat and overlays.

## Rules being tested

Verification rule engine and observation phases: `docs/ARCHITECTURE.md` §7.5–7.6. In short: an
unfinished step is never a mistake; a correction needs a clear mistake or a violated criterion seen in
`OBSERVE_CONFIRMATIONS` (default 2) observations in a row, one more for an unlisted mistake;
observation never approves; only verification approves and advances.
