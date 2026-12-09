# Architecture changes (accepted)

> **Accepted 2026-12-09:** merged into `development` with `experiment/spatial-guidance`. Current state: ARCHITECTURE.md §7.1, §11–14. The text below is kept as history.

> Status: **proposed**. These changes exist only on `experiment/combined-perception`, not on
> `development`. [ARCHITECTURE.md](ARCHITECTURE.md) stays the description of `development`. When this
> branch is validated and merged, fold each change into the ARCHITECTURE.md section it names, mark it
> accepted here, and keep this file as the history.
>
> Evidence: [visual-perception/EXPERIMENT-GEMINI-LIVE.md](visual-perception/EXPERIMENT-GEMINI-LIVE.md),
> [visual-perception/PERCEPTION-EVALUATION.md](visual-perception/PERCEPTION-EVALUATION.md),
> [visual-perception/LIVE-OBSERVER.md](visual-perception/LIVE-OBSERVER.md).

## What does not change

- `/verify` (judge) and the rule engine own approval and progression (ADR 4, 5). No observer can
  approve a step or advance the attempt.
- `decide()` turns every observation into the same `ObservationResult`, with the same confirmation
  rules, whichever model observed. One addition from Method 1: "Nothing changed" and similar strings
  are not counted as actions (I4).
- Ingestion, the step schema, data model, auth and the Postgres-for-development flag.

## Changes

| # | Change | Replaces in ARCHITECTURE.md | Why (measured) |
|---|---|---|---|
| C1 | **Gemini Live can be the frame observer.** The browser streams frames (1 per second) into a Live session; at each heartbeat look it asks for a report through one function, `report_observation`, which the API validates and passes to `decide()`. Advisory only: the function cannot approve, advance or change state. | ADR 6 ("Live = voice only"), §7.1 row "Frame observation", §7.4 | Live answered in 1–1.5 s vs 6–9 s for `/observe`, with far fewer false "looks done" on replay; in the real-camera run it caught two errors `/observe` missed. |
| C2 | **Observer modes** `heartbeat` (today's `/observe`), `shadow` (`/observe` guides, Live is only logged, both judge the same frame at the same moment) and `live` (Live guides). Set by `NEXT_PUBLIC_OBSERVER` or `?observer=`. | §6.3 (the `POST /observe` box) | Lets the two methods be compared on identical input, and lets the demo switch back instantly. |
| C3 | **Fallback in live mode.** A Live look that fails or takes longer than 6 s is answered by `/observe`; after 3 failures in a row `/observe` answers alone for 60 s, then Live is tried again. UNCERTAIN is an answer, not a failure: the person is asked for a better view. | §7.8 (new rows "Live observer down / slow") | Verified with a real Live session. Guidance never stops when Live or Google's service has a bad patch. |
| C4 | **Evidence frames with `/observe`** (Method 1). Up to 4 small keyframes taken when the picture changes between looks go with the next look, so the model sees the action, not only the end state. Plus a tremor-proof motion threshold and a drift-tolerant change test. | §6.3 rule "No previous image is sent" and "Change detection" | Replay: fewer wasted looks (9 → 4 on clip 2), no missed states from tremor or sub-pixel drift. |
| C5 | **Live session handling.** Ephemeral token from the API with the configuration locked (model, prompt, tool, context trimming); automatic reconnect, with a new token when Google refuses to resume (it does after ~10 min); context trimmed at 20K tokens (down to 10K) with the step text repeated in every report request. | §5 / §11 security line (ephemeral tokens already planned) | Without trimming, answers slowed from 2.3 s to 5.5 s in 13 min and half the reports were lost; with it, 1.5 s flat and equal accuracy. |
| C6 | **New endpoints** `POST /attempts/:id/live/session` (token), `GET …/live/context` (current step text), `POST …/live/report` (validate → guard → `decide()`), `POST …/live/event` (client events to the log). | §5.2 module list | Needed by C1–C5. All refuse reports for a step the attempt has left (409). |
| C7 | **Observation model default:** Gemini 3.5 Flash Lite for `/observe` (Flash is kept for `/verify`); Live model `gemini-3.8-live`. | §7.1 | Flash's free tier is 20 requests a day; Flash Lite 500; Live has no daily cap. |
| C8 | **Spatial visual guidance (planned, branch `experiment/spatial-guidance`).** Part-level target, goal point, motion and wrong-part location added to the existing observation; local point tracking (`flow.ts`) keeps graphics on the moving part; Canvas 2D renderer. Design and status: [spatial-guidance/README.md](spatial-guidance/README.md). | §5.1 overlay renderer, §7.4, §6.3 | Not built yet; Phase 1 measures Gemini point accuracy first. |

## Considered and rejected

- MediaPipe hands, optical flow and other CV libraries as look triggers: no measurable gain, more
  complexity (kept on `claude/perception-signals-cbde5b`). Matches §7.4 "no custom CV".
- Two AI observers running together in production, or voting between them.
- Rotating Live sessions every 30–60 s, or a fresh session per step: worse (cold starts).
- A fixed-rate frame buffer: duplicates and cost; change-driven keyframes (C4) cover it.

## Open before merging

- One real-camera run in `live` mode with the trimming fix.
- One run with a real object (demo task), since all evidence so far is from the finger test.
- Live uses the shared 65K tokens/minute quota per key: about 3–4 users at once.
