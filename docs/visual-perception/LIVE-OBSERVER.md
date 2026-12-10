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
3. Session options (experimental): `NEXT_PUBLIC_LIVE_SESSION=attempt|step` (step = fresh session at
   every step) and `NEXT_PUBLIC_LIVE_ROTATE_MS` (reopen after this long, carrying the last
   observation over as text; 0 = off). Pacing and stream settings are listed in `apps/web/.env.development`. Defaults: a 1 fps stream between looks; no settle while streaming; in live mode at least 3 s between looks and a periodic look every 10 s.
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

## Recorded clips: comparing observers under identical conditions

A live run shows only one observer configuration at a time (shadow mode adds `/observe`). To
compare `/observe`, Live with one session per attempt, Live with rotation and Live with a session
per step on **the same input**, record each scenario once and replay it through every arm.

1. Record with the Windows Camera app or a phone, at 720p or more, 30 s to 3 min per clip. Make
   at least one long-step clip (more than 2 minutes in one step). Hold the camera as a user would.
2. Put the clips in a folder outside the repository. They are never committed.
3. For each clip, write a few lines saying what happened and when, for example "0–10 parts on the
   table; 12 s picked up screw A; 20–25 hand covers bracket; 40 s wrong screw (B) inserted". The
   ground truth is checked against the frames before scoring.
4. Name the task and steps performed (an existing published workflow is best). Each clip gets a
   step file (the `step.mjs` shape, or `{"steps": [{"from": s, "step": {...}}]}` for several steps)
   and a `<clip>.gt.json` (format in `score.py` `load_gt`).

The arms are run with `eval-live.mjs`: `--arm gated-stream`, plus `--rotate 60` or `--scope step`.
The baseline is `eval-observe.mjs`.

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

## Combined branch (`experiment/combined-perception`)

Method 1 (`claude/perception-eval-progressive`: tremor-proof motion threshold, drift-tolerant change
test, change-driven evidence keyframes, multi-frame `/observe`) merged with the Live observer. One
heartbeat and one evidence buffer serve both:

- **heartbeat**: `/observe` with the evidence frames (Method 1).
- **shadow**: `/observe` (with evidence frames) drives guidance; Live is asked about the same frame
  at the same moment and only logged (`capturedAt` on every Live line). Use this for the comparison.
- **live**: Live answers (1 fps stream, session recovery). A Live look that fails or takes longer
  than 6 s (report) / 8 s (age) is answered by `/observe` with the evidence frames; after 3 in a row,
  `/observe` answers alone for 60 s, then Live is tried again. UNCERTAIN is an answer, not a
  failure: the person is asked for a better view.

`decide()`, `/verify` and step progression are unchanged, apart from Method 1's I4 (no-change
strings such as "Nothing changed" are not counted as actions).
