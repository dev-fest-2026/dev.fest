# Experiment case record

Use one short Markdown file per case such as `CV-02-E01.md`. Keep evaluations and decisions linked by ID. Use the same structure for rejected or stopped cases.

| Field | Record |
| --- | --- |
| Problem and hypothesis | Observed failure, one proposed change, expected measurable effect and linked prior work |
| Baseline and candidate | Base and candidate SHAs, worktree, owner, commands, model and config, public interface, flag and fallback |
| Data and protocol | Released group references, protocol version, eligibility, hard gates, target delta and resources |
| Results | Validator's report, actual counts, latency and cost, limitations and missing evidence |
| Failures and diagnosis | Sanitized recording IDs and timestamps, expected vs. observed, root cause confirmed or suspected |
| Decision and handoff | Accept, revise, reject or integrate. Evidence, remaining risk, rollback, next owner and deadline |

Never include private final assets or raw output frames. No candidate case has started.
