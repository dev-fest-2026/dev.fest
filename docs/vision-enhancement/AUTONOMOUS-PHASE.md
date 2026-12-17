# Autonomous phase

## Current state and execution order

Baseline `89ddacb` has passing API, web and local PostgreSQL suites. The app follows the [integration map](ARCHITECTURE.md). Browser capture and heartbeat select frames and evidence, the primary observation path builds a parts report and then judges it, and web guidance expires or suppresses uncertain targets. Observation readiness is advisory. Explicit verification has its own request reserve, evidence rules and persisted advance. The current two-stage offline observer does not pass the legacy prompt's previous observation or references to the model. Changes to confirmation count affect local scoring. Full history and reference prompting need their own comparison before claiming a gain.

The latest code corrects replay causality, advice cache input identity and proof approval. Logged webcam rehearsals established a real primary verification pass and a covered proof hold. The local no-dispatch dark check and fresh provider uncertainty during observation remain distinct physical tests. Cached model failures and budget stops cannot count as a covered-view observation. See [rehearsal notes](demo/readiness.md) and [second audit](research/second-pass-audit.md).

| Category | Scope and dependency |
| --- | --- |
| A | Preserve the replay fixes, prevent offline score reuse with changed inputs, test fixture completeness and fail-closed behavior, review provider failure logs and prepare the handoff. Start here. |
| B | Compare native resolution and ROI on matched timestamps, test chronological evidence selection, overlay expiry, occlusion and model quota handling with deterministic inputs, then validate promising changes on recordings or target hardware. Establish E0 before changing the detector or schedule. |
| C | Live dark and partially obscured cover paths, ring or circuit physical states, phone motion and tracking, and a complete physical workflow. Group these in the [physical backlog](evaluation/physical-validation.md). |

## Case EVAL-01

Coordinator owns the offline CLI and progress record. Baseline is `89ddacb`. Independent evaluation owns the frozen gates. Budget is zero provider requests and synthetic local inputs. Hypothesis is that binding answers to the inputs that produced them and treating reuse as read-only prevents invalid benchmark comparisons. Matching data must re-score at zero calls. Changed media, references or step context, missing answers, legacy exports, incompatible explicit model configuration and missing selected files must fail visibly. Preserve model and fallback provenance and keep confirmation-only re-scoring available. Validate with a fixture and review independently before closing the case.

## Checkpoint and handoff

| Check | Baseline | This phase |
| --- | --- | --- |
| EVAL-01 stale media | A synthetic legacy response at `89ddacb` scored **1/1** even after its photo bytes changed. The network guard recorded zero provider dispatches. | A matching versioned export scored **1/1** with zero calls. Same-name photo and reference changes, changed step text, a missing answer, a model mismatch, a legacy export, JSON null, duplicate case IDs and missing media each failed visibly in the synthetic regression. |
| Replay timing | Before `89ddacb`, the late look got coverage credit and the delayed clip used a future frame. | Existing fixtures reconfirmed **0/2** timely coverage and a first look at **3.2 s** for a clip starting at **3.0 s**. These are scheduling measurements. |
| Runtime safeguards | The prior simulated browser run passed blocked-camera and primary-only gates. The prior real primary verifier passed both steps and a separate black photo held. | Local rerun passed **121 API unit**, **109 web unit**, **37 PostgreSQL end-to-end** tests and both synthetic replay runs. The current checkout inherits the primary-only, conflicting evidence and proof replacement checks. The new evaluator changes no app runtime path. |

EVAL-01 implementation and automated validation are complete. The independent evaluator ran `node --test scripts/eval-vision.test.mjs`, confirmed the provider path is unreachable on offline misses and inspected namespace separation. The evaluator's first review detected a falsy JSON export that bypassed the offline check. The implementation now derives offline mode from the command argument, and the regression covers JSON null. A dedicated research reviewer cross-checked the historical camera evidence and provider logs. No real provider requests were sent in this phase.

Saved answers now bind the role, prompt revision, case/frame, exact media and reference order, and step context. The export includes configured job models and the model/fallback provenance returned per answer. Media identity uses SHA-256. This binds stable inputs for the current evaluator. If future model prompts consume earlier observation memory, the prompt version and saved identity must include the newly consumed state. Existing legacy exports lack this provenance and are ineligible for offline scoring. Retain them as historical logs. [Node.js hash documentation](https://nodejs.org/api/crypto.html#cryptocreatehashalgorithm-options)

A live replay attempt had reached its app-side observation cap when camera-cover evidence was requested. Separate historical “temporarily unavailable” responses map to the provider's server-error class. They do not disclose a specific status or establish the provider root cause. Leave verification capacity reserved and log these failure classes separately.

The branch contains two historical finger annotation sidecars. The targeted worktree inventory found no matching videos or suitable Arduino or ring footage. No accuracy, recognition, tracking, latency or cost improvement is claimed. Defer detector installation, new reference prompts, scheduler tuning and tracking integration until the paired baseline can expose a measured gap. Fresh model export or a matching versioned export is required for the recorded benchmark.

**Physical validation pending.** Start with the complete lens cover, then partial cover with an under-cap provider response, then a visible correction. Collect the tabletop and motion footage in the same session. Use the [physical backlog](evaluation/physical-validation.md) for equipment, budgets, actions and acceptance criteria. The recorded benchmark remains gated on usable annotated recordings, and full physical validation remains open.
