# One-day plan • 24 elapsed hours maximum

For the current Arduino recording window, follow the shorter [eight-hour mission](EIGHT-HOUR-MISSION.md).

Hours are relative to the team's start of the development window. Parallel sessions may overlap. Preserve time for a stable demo and let contributors work normal shifts.

| Elapsed | Work and exit condition |
| --- | --- |
| 0–2 h | Coordinator confirms scope and access. Evaluation designer and researcher review preserved setup, hazards and hardware |
| 2–5 h | Intake and group recordings, annotate positive and negative cases, run baseline and freeze candidate margins. Independently reproduce the known test-fixture issue in isolation |
| 5–11 h | Attempt CV-09 verification work where a defect is reproduced. Run separate small comparisons for CV-02 resolution/cropping, CV-01/06 visual prompting and CV-03 tracking. Use one writer per worktree |
| 11–15 h | Validators compare paired runs. Analyst checks missed evidence, drift, latency and false approvals. Stop candidates that hit the time, hardware or resource cap |
| 15–18 h | Make targeted fixes to the best supported candidates and revalidate |
| 18–21 h | Freeze the candidate, run sealed evaluation and integration checks including disabled-flag parity and rollback |
| 21–24 h | Regression and demo rehearsal, backup recording of a verified run, limitations and handoff |

**First priority now** is recorded-video baseline preparation and verification-gate coverage. Synthetic cases can exercise timing and failure handling while recordings are unavailable. Validate the replay preflight and add deterministic verification-contract coverage before scoring E0 or interpreting candidate gains. The [second research pass](research/second-pass-audit.md#lab-order) records the fixtures and the gates. Hold candidate implementation until there is a measurable baseline for the proposed change.

CV-04 camera motion, CV-05 occlusion, CV-07 spatial cues, CV-08 additional evidence requests and CV-10 latency are additional work packages. Prioritize them only when they explain a measured failure. Full SAM 2, ARCore, custom training, 3D mapping, scene graphs and broad model comparisons are optional. Defer them if hardware, licensing, setup or the deadline blocks a small comparison.
