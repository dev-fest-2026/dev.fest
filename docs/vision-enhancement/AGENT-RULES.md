# Working agreement

Start with [context](CURRENT-CONTEXT.md), [baseline](BASELINE.md) and [priorities](NEXT-STEPS.md). Check the branch, HEAD, worktree and status. Preserve other contributors' edits. Use sibling worktrees for parallel writers and record their base SHA. Keep the submitted baseline, existing branches and original local app protected. Production integration requires explicit approval after independent validation.

## Roles and ownership

These are six roles. Run only the independent work that benefits from parallel sessions. Use native Codex delegation for scoped reviews and fault triage. Use an isolated worktree with one owner per file set for writes.

| Role | Owns | Passes on |
| --- | --- | --- |
| Engineering coordinator | Context, priorities, resources, decisions and integration | Assigns scope, write paths, base SHA, dependencies, deadline and call budget. Reviews evidence and accepts, revises or rejects |
| Research | `research/` | Compares published results, products, code, weights, hardware, runtime and licenses. Revisits alternatives when a failure warrants it |
| Evaluation design | Protocol and public fixtures in `evaluation/`. Labels and split manifest in evaluator-controlled storage | Writes cases from product requirements and freezes eligibility, metrics and budgets before development |
| Development | Assigned code, unit tests and case record in `experiments/` | Supplies candidate SHA, switch, config, reproducer, resource usage and rollback |
| Independent validation | Evaluation runs and sanitized results in `evaluation/` | Runs immutable inputs and candidate against the same protocol as baseline. Reports actual results and regressions |
| Failure analysis | Diagnosis linked from the case record | Gives the failing timestamp, intermediate evidence, suspected or confirmed cause and smallest retest |

Development and validation share the requirements and interface. Developers work from development materials and released validation summaries. Validators leave candidate code untouched. Use evaluator-controlled storage or a separate account or machine to restrict access to final data and labels. Git worktrees and same-session subagents provide code isolation and task scope. Their shared permissions cannot enforce a hidden dataset.

## Handoff and cleanliness

Use a case ID across reports. Before work, record owner, assigned paths, baseline, dependencies, permitted inputs, time and API budgets, and expected output. After each run, update the case with command, commit, configuration, evidence, limitations and next owner. The coordinator updates [progress](PROGRESS.md) and [decisions](DECISIONS.md) after material changes. Record rejected configurations and reasons. Review status and diff before staging. Exclude raw media, exports containing frames, private labels, credentials, models and logs from commits.

Run tests with isolated local databases and storage. Default to mocked inference for functional tests. Use separately authorized nonproduction credentials and an explicit call cap for model benchmarks.
