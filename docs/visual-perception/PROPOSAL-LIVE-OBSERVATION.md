# Proposal: continuous observation with the Gemini Live API

Status: **proposal, for the user's decision.** Nothing is built. It would be an experiment branch,
off by default. Today's heartbeat and `/observe` stay the fallback, and `/verify` stays the only
thing that approves a step.

## Why

Today's limits, from LIVE-TEST.md and the experiment so far:

- The heartbeat sends one snapshot per request, at least 5 s apart. An answer takes 2.3–9 s.
- An action between two looks is not seen: the system sees states, not motion.
- The request budget limits how often we can look.

The quota page (AI Studio, 2026-12-08) shows that the Live models (Gemini 4 Live, 3.8 Live,
3 Flash Live) have **no per-minute or per-day request cap, only 65K tokens per minute**. A Live
session can watch a stream of frames instead of single snapshots. That attacks the delay and the
missed actions directly. Local signals (pixel, flow, hands) only decide *when* to look.

## Facts from the Live docs (checked 2026-12-08)

The docs are at aistudio.google.com/docs/live-api, plus its session-management, capabilities and
ephemeral-tokens pages.

| Topic | What the docs say | What it means for us |
|---|---|---|
| Video input | JPEG frames, **at most 1 per second**, sent as realtime input over a WebSocket. Browsers can connect directly | 1 fps instead of one look every 5–15 s. Very fast actions can still fall between frames |
| Output | Native-audio Live models **reply only in audio**. Text comes as a transcription. JSON-schema output is not documented | Structured results must come back as a **function call** (`report_observation`), validated by Zod |
| Function calling | Supported. Non-blocking calls on Gemini 4 Live; synchronous only on 3.1 Flash Live Preview | The tool arguments carry phase, state, change, message and boxes |
| Context without a reply | Content can be added without starting a turn; on 4 Live, a turn includes all video frames | Step context can be updated in a running session |
| Proactive behaviour | Proactive audio is always on for 4 Live and 3.8 Live. Proactive video is 4 Live only, off by default | The model decides when to speak. We **do not play its audio**; our voice says only validated text |
| Session length | Audio+video sessions last 2 min without compression. Sliding-window compression allows unlimited length. A connection lasts about 10 min, with a warning first. Resumption handles last 2 h | Turn compression on, reconnect on the warning, resume |
| Tokens | Per-frame cost in Live is not stated. A small image is 258 tokens | About 15.5K tokens per minute at 1 fps, under 65K/min (to measure). Context is 32K–128K, so compression is needed after a few minutes |
| Ephemeral tokens | Short-lived, issued by our backend. By default: one use, 30 min to expiry, 1 min to start a session. The session config can be locked | The API key never reaches the browser; the backend fixes the model, system instruction and tools |
| Concurrent sessions per key | Not stated | To check before any multi-user demo |

## Proposed design

```
camera ─► local signals (pixel / flow / hands) ─► frame rate: 1 fps while active, 0.2 fps when idle
             │
             ▼
      Live session (browser, ephemeral token; config locked by the backend:
             step context, report_observation tool, audio output ignored)
             │  report_observation({phase, observedState, change, message, highlights})
             ▼
      POST /api/attempts/:id/observe-report ─► Zod + the existing decide()
             (confirmations, in-progress ≠ mistake; no Gemini call, stores nothing)
             ▼
      ObservationResult ─► existing UI, voice.ts, overlay.ts (unchanged)

"Check my step" ─► /verify (Flash, 20 a day) ─► rule engine ─► progression (unchanged)
```

- **The backend stays in charge.** The model's report goes through the same `decide()` as today, so
  the false-correction safeguards still apply. Only `/verify` approves.
- **Local signals still pay off.** They set the frame rate, which keeps tokens low. They also tell
  the model "the action just ended" through the context, rather than paying for frames of a still
  scene.
- **Step change.** Send the new step context into the running session without starting a turn. If
  that proves unreliable, open a new session per step.
- **Fallback.** On any Live failure (token, connection, invalid reports), switch back to the
  heartbeat and `/observe` automatically. Flag: `NEXT_PUBLIC_OBSERVER=heartbeat` (default) or `live`.

## What would change

| Area | Change |
|---|---|
| API | New `POST /api/live/token` (ephemeral token with locked config). New `POST /api/attempts/:id/observe-report` (validates a Live report and runs `decide()`) |
| Shared contracts | `report_observation` tool schema = today's observation fields |
| Web | `LiveObserver` (WebSocket, frames, reconnect and resume), behind the flag. The heartbeat stays |
| Not touched | `/verify`, rule engine, progression, voice.ts, overlays, request budget for checks |

## Risks

- **No guaranteed JSON.** A function call can be malformed or missing: Zod drops it and the next
  frame is used. There is no reply at all if the model decides not to call the tool, so a periodic
  "report now" prompt may be needed.
- **Continuous reasoning can over-report.** Seeing an action half done as a mistake is the risk.
  `decide()` with confirmations stays in front of anything said.
- **Still 1 fps.** Fast actions can be missed, but far fewer than with 5–15 s gaps.
- **Privacy.** Continuous video of hands goes to Google, not single snapshots. This needs a clear
  notice in the UI. Clips used in tests stay local.
- **Phone data and battery.** At about 40 KB per frame, 1 fps is about 2.4 MB per minute. Local
  signals cut it while the scene is idle.
- **Unknowns.** Concurrent sessions per key, real tokens per frame, report latency, and how
  reliably the model calls the tool on 3.8 Live compared with 4 Live.

## How it would be measured (no daily quota spent)

Live has no daily cap, so recorded clips can be replayed through a real Live session at 1 fps. The
ground truth is the action marks from the replay harness. Compare with the heartbeat on the same
clips:

| Metric | Heartbeat today | Live | Target |
|---|---|---|---|
| Delay from action end to report | 1.4 s + answer time (2–9 s) | – | at least 2 s sooner |
| Actions reported (out of those marked) | – | – | higher |
| False MISTAKE reports | – | – | no more than heartbeat |
| Tool calls valid / missing | n/a | – | ≥ 95% valid |
| Tokens per minute | n/a | – | well under 65K |

## Steps

| # | Step | Size | Output |
|---|---|---|---|
| L0 | Spike: browser → Live with an ephemeral token, frames at 1 fps, `report_observation` tool, measure latency and tokens | small | go / no-go numbers |
| L1 | `observe-report` endpoint reusing `decide()`; `LiveObserver` behind the flag, falling back to the heartbeat | medium | working path |
| L2 | Replay evaluation against the heartbeat on the clip set | small | the table above |
| L3 | Decision: merge behind the flag, keep experimenting, or drop | – | – |

## Decisions needed from you

1. Go ahead with **L0** on an experiment branch? It adds a token endpoint, which is an API change.
2. **Model:** Gemini 4 Live (proactive video, non-blocking tools) or 3.8 Live? I recommend 4 Live
   for the spike.
3. **Privacy:** is continuous streaming acceptable for the demo, with an on-screen notice?
