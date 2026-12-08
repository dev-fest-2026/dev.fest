# Running the Gemini Live observer (experiment)

Branch `experiment/gemini-live-perception`, worktree `.claude/worktrees/gemini-live`. Results and
design: [EXPERIMENT-GEMINI-LIVE.md](EXPERIMENT-GEMINI-LIVE.md).

## Setup

1. API: the same `GEMINI_API_KEY` as today (in `apps/api/.env.development.local`). Optional settings:
   `GEMINI_LIVE_MODEL` (default `gemini-3.8-live`), `LIVE_OBSERVE_CONFIRMATIONS` (default 2),
   `LIVE_MAX_REPORT_AGE_MS` (default 8000). Set `API_LOG_FILE` so the run can be summarised.
2. Web: choose a mode with `NEXT_PUBLIC_OBSERVER`, or per visit by adding `?observer=` to the attempt page URL:
   - `heartbeat`: today's `/observe` (default).
   - `shadow`: `/observe` drives guidance; Live gets the same looks and its reports are **only logged**. **Start here.**
   - `live`: Live drives guidance. After 3 failed looks in a row it falls back to `/observe` (the chip shows "fell back").
3. Pacing and stream settings are listed in `apps/web/.env.development`. Defaults: a 1 fps stream between looks; no settle while streaming; in live mode at least 3 s between looks and a periodic look every 10 s.
4. Run one session at a time: concurrent sessions share the key's 65K tokens per minute.

The page shows a chip `Observer: <mode> · Live n ok / m failed`. The browser console logs
`[observer:<mode>]` events (open, goAway, reconnects, stale drops, shadow pairs).

## Scenarios (record the screen or phone video so results can be checked by hand)

Run each one in **shadow** mode first, then in **live** mode. Write down the start time of each
scenario so it can be found in the log.

| # | Scenario | Do this | What to look for |
|---|---|---|---|
| 1 | Stationary, stable camera | Hold the start position for 30 s | No actions, no mistake or "looks done" candidates |
| 2 | Camera moves only | Pan or tilt the phone over a still scene | `change` stays null; no false actions |
| 3 | Object moves, camera still | Move one part across the table | The action is named; the state is updated |
| 4 | Both move | Move the part while panning | Same as 3, with no extra actions |
| 5 | Small movement | Rotate a screw or part by a few mm | Does the gate look? Does Live name it? |
| 6 | Occlusion | Cover the part with a hand for 5 s, then uncover it | NOT_VISIBLE while covered, never ABSENT or VIOLATED |
| 7 | Similar objects | Two identical-looking screws, use one | Which one is named; any box swaps |
| 8 | Wrong order | Do step 3's action during step 2 | A PREMATURE or KNOWN mistake, said only once confirmed |
| 9 | Half done / done | Stop halfway, wait, then finish | IN_PROGRESS, not MISTAKE; "looks done" only at the end |
| 10 | Poor view | Dim light or a far-away camera | UNCERTAIN plus a view request; no guessing |
| 11 | Step transition | Pass "Check my step", then continue | No report for the old step is accepted (409 in the log); new context is sent |
| 12 | Network loss | Turn wifi off for 5 s mid-step | Reconnect or resume; no stale report; fallback if it stays down |
| 13 | Long step (stickiness) | Keep changing the state for more than 2 minutes | Do the late changes still appear? |

## Summarising a run

```powershell
node apps/api/scripts/live-eval/summarize-log.mjs <API_LOG_FILE> --since 2026-12-09T10:00
```

Per mode, the summary shows:
- latency (mean and p90), tokens, and frames per report
- rejected reports, with the reason
- guard flags
- phases
- **mistake and "looks done" candidates** (each one must be checked against the video)
- named actions and how many objects had boxes

In shadow mode it also compares each Live answer with `/observe`: the same phase, the same
criteria, actions only one of them saw, and the disagreements listed side by side.

## Replay evaluation (no camera)

Extract frames locally at 2 fps (see the experiment report), then run the following. All paths are
local; frames are never committed.

```powershell
python apps/api/scripts/live-eval/gate_sim.py <frames> > looks.json
```

```powershell
node --experimental-strip-types --no-warnings apps/api/scripts/live-eval/eval-live.mjs --frames <frames> --arm gated-stream --looks looks.json --out r.jsonl
```

```powershell
node --experimental-strip-types --no-warnings apps/api/scripts/live-eval/eval-observe.mjs --frames <frames> --looks looks.json --out r.jsonl
```

```powershell
python apps/api/scripts/live-eval/score.py --summary r.jsonl
```

Ground truth in `score.py` covers only the four finger and camera clips. New clips need new entries there.
