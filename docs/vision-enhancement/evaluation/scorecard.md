# Perception scorecard

Status on 17 December 2026. Functional requirements below are fixed for this phase. Labeled baseline values and numerical comparison margins are pending recordings. The evaluator must freeze the protocol and candidate-specific targets before candidates are built.

| Metric | Measure | Direction |
| --- | --- | --- |
| Object recognition | Correct one-to-one class and location matches ÷ visible labeled required appearances. Report unmatched predictions as a count and fraction | Higher recall, fewer false detections |
| Small-object recall | Same numerator and denominator on a predefined size subset measured on the source frame. Include absent look-alikes | Higher |
| Tracking accuracy | Positions matched within the frozen tolerance ÷ all eligible visible object-frames. Missing tracks count as misses | Higher |
| Identity switches | Wrong ID transitions and count per eligible same-object transition | Lower |
| Occlusion recovery | Correct identity reacquired within a fixed window ÷ eligible visible-again occlusions. Report time and misses | Higher recovery |
| Camera-motion errors | False object-motion events ÷ labeled camera-only episodes | Lower |
| Guidance latency | Eligible event to first correct rendered or spoken cue. Report p50, p95, and missed cues or timeouts | Lower |
| False acceptance | Incorrect or incomplete verification attempts approved ÷ eligible incorrect or incomplete attempts | Lower |
| False rejection | Correct verification attempts rejected ÷ eligible correct attempts. Report insufficient-evidence retries and timeouts separately | Lower |
| API usage | Calls, retries, tokens and estimated cost per attempted and per completed task | Lower |
| Task completion | Successfully completed tasks ÷ eligible attempts. Report retries and abandonment | Higher |

Freeze the class vocabulary, frame rate or sampled timestamps, match tolerance, small-pixel threshold, observation and recovery windows, scenario mix, repeats and resource ceilings. Report counts, denominators, per-session paired deltas and unscored cases. Use unavailable for missing evidence and zero only for measured zero. Separate real end-to-end cue delay from simulated event-to-look delay. A high detection score cannot compensate for a safety-gate failure.

## Functional gates

- A blocked, covered or unavailable camera event cannot confirm a correction. Test a blocked event between eligible looks. Pending history may survive as long as the blocked event does not confirm it.
- Missing or inadequate evidence cannot approve the step. Verify persisted attempt position as well as the response. Perception readiness alone never advances a step.
- Unavailable or uncertain tracking cannot display a confident overlay. Include lost tracking, late responses, camera movement and reacquisition.
- Candidate failures must preserve the verification safeguards and existing fallback. Test quota, timeout, malformed evidence, cancellation and disabled-feature parity. Reject a configuration with unsafe approval or advancement, even if detection improves.

Keep results per independent recording. Document each failure by sanitized case ID, relative timestamp, expected and observed behavior, root cause status and proposed retest. Report functional checks and final holdout outcomes separately.

Methodology references. [OpenAI evaluation best practices](https://developers.openai.com/api/docs/guides/evaluation-best-practices) · [Google Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml) · [scikit-learn grouped splitting](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupShuffleSplit.html)
