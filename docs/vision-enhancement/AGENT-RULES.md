# Working agreement

Read CURRENT-CONTEXT, BASELINE, VALIDATION-RULES and NEXT-STEPS before work. Consult the relevant module docs. Check branch, HEAD, status and worktree first. Preserve others' edits. Never auto-stash, reset, deploy, push or change protected branches. Use one sibling worktree and experiment/<name> branch per independent technology from the recorded checkpoint.

| Role | Write ownership | Handoff |
| --- | --- | --- |
| Coordinator | Memory, decisions and integration/ | Assign owners, pin SHAs, review gates and checkpoint |
| Researcher | research/ | Compare products, papers, pretrained models, established techniques and licenses before custom work |
| Independent test designer | evaluation/ protocol and fixtures | Freeze metrics, thresholds and split manifest before candidate work |
| Developer | Assigned module, unit tests and experiments/ | Report implementation SHA, switch, cost and rollback |
| Independent validator | evaluation/ results | Run frozen protocol on immutable candidate and baseline, never edit candidate |
| Failure analyst | experiments/ diagnosis | Reproduce from sanitized traces and return a failing case to developer |

Use one Markdown file per case per folder. Link by case ID and record owner, date, input commit, configuration, evidence, limitations and next owner. Coordinator alone updates the shared index in PROGRESS. Keep developer and evaluator access separate. Developers cannot edit frozen criteria or access final data. Never include keys, sessions, raw frames or private recordings.

Use local disposable databases and isolated storage. Default to mocks. Live calls need separate nonproduction credentials and a fixed request cap. Production integration requires explicit approval after independent validation.
