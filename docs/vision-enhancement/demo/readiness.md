# Rehearsal and release gates

## Observed on 17 December 2026

- The public health endpoint returned API OK, database up and storage up. This was an unauthenticated GET. Current release SHA, active observer, effective model IDs, billing/quota and session state remain unverified. The 16 December audit reports heartbeat in the deployed web bundle. Source and build config agree that the default is heartbeat in the absence of an override. Record the actual observer label and release metadata in the run sheet.
- On the submitted behavior, local regressions reproduced both defects. An `UNCERTAIN` or unconfirmed `IN_PROGRESS` observation after a mistake returned “That’s fixed.” A stub result marked as a fallback pass persisted an approved submission and advanced the attempt.
- On `development/vision-enhancement`, an uncertain observation can display a visibility warning, and inconclusive progress carries no correction confirmation. A confirmed readiness result still says “Looks done” and prompts the explicit check. This advice feeds both the alert and speech.
- A fallback-only pass now returns `INSUFFICIENT_EVIDENCE` and a retry message. The persisted submission stays pending on the same step. The end-to-end test then retries the same proof with a primary-model pass and verifies advancement. A definite fallback failure can still reject. The offline scorer applies the same fallback gate.
- Full local rerun passed 120 API unit, 109 web unit and 36 API end-to-end tests. Both application builds, web route type generation, both type checks and lint for changed web files passed. Full web lint still reports the [baseline](../BASELINE.md) error in the separate dev guidance page. Logs for both reproductions and the rerun are under `.turbo/audit/p0/`.
- The regressions use a simulated blocked observation and a mocked Gemini fallback with a dedicated local database. Physical-camera behavior, live provider failures and real-photo error rates require rehearsal. The judge cache remains a separate investigation.
- The audit flags demo access credentials published in repository history. Treat them as exposed. An authorized release owner should rotate them, revoke affected sessions, remove the public references, and confirm a least-privilege intern login. This check did not authenticate, rotate credentials, change billing, publish data, or deploy.

## Order of work before stage

| Order | Owner | Gate and evidence |
| --- | --- | --- |
| 1 | Release owner | Confirm event challenge rules, exact demo revision, runtime mode and model IDs through release metadata and sanitized logs. Resolve exposed credentials and use a separate rehearsal account and permitted data. Check allowance, API cap, logs, and fallback. |
| 2 | Validation and development | Local controlled cases passed after both fixes. Confirm on the pinned demo build and physical camera. Review the retry experience when the primary model is unavailable. Evaluate cache reuse separately. |
| 3 | Evaluator | Run E1 and E2 on the pinned build. Count real photo verdicts separately from unit/e2e assertions. Report a failed or missing gate explicitly and freeze safely. |
| 4 | Presenter and evaluator | Run E3 and E4 on the intended device and venue-like setup. Choose the observer from evidence. Pick a simple task, retest the selected configuration and run E5 and E6 as time and quota permit. Save a short successful offline backup when authorized. |
| 5 | Coordinator | Record which gates ran, the selected candidate and observer, and who approved use. If unsafe behavior is observed or real verification remains untested, constrain the live demo to the verified workflow or use the labeled backup. Hold production integration for explicit approval. |

Run the test cards in a dedicated rehearsal environment with a separate account, storage and explicit call budget. Use production only for team-authorized release smoke checks. Avoid test writes to the public demo database. Pin date/time, release, task version, observer and model IDs, network, device, case-set hash, attempts and call cap. Record timeout, insufficient evidence and retries separately. Keep case media, labels and raw inference outputs private.

## Test cards

| ID | Procedure | Record and decision |
| --- | --- | --- |
| E1 • False accept and reject | Target 30 eligible wrong or incomplete photos and 15 correct photos. Include missing or wrong components, wrong states and obscured views. Label cases before collection is scored. Run explicit verification using a frozen task and reset attempts. An offline `apps/api/scripts/eval-vision.mjs --mode verify` run can score eligible photos with the real rule engine. Use app-level checks for persisted advancement. | Wrong approved ÷ wrong eligible. Correct rejected ÷ correct eligible. Also report unavailable, unclear, skipped, and whether step position changed. With 0 in 30, say “0 of 30 on this set.” Missing or inadequate evidence advancing is a hard failure. |
| E2 • Mistake and recovery | Ten trials including three occlusion cases following a visible mistake. Include real visible correction. | Correct part, cue delay, blocked-camera confirmations and whether correction was visible. A blocked condition never confirms a correction. |
| E3 • Observer choice | Five matched complete rehearsals per mode if budget allows. Pin heartbeat and Live separately and confirm the mode in the UI. Alternate the order where possible. | Compare correct cue latency, advisory false cues, completion, 429/503, fallback and calls. Choose Live only if it improves useful guidance without more false readiness or reliability failures. |
| E4 • Camera-only | Three minutes of camera movement, background motion and light changes with no intended task action. | False cues, stale overlays and calls by mode. The expected result is no false announcements or confident stale cues. |
| E5 • Completion | Up to ten independent runs across at least two people, including a first-time user. | Unassisted completions ÷ attempted runs, time, retries and blocking step. Report actual coverage if the window is shorter. |
| E6 • Bad-day rehearsal | Exercise a cold start, venue-like mobile data and a short connection loss. | Recovery, user-visible error, whether a reload or presenter handoff was needed. Validate the timed backup switch. |

Minimum stage record. Log case ID, time, build, task/step version, observer/model, expected outcome, actual cue or verdict, position before/after, response time, calls, and operator note. Keep state and source timestamps for guidance. Preserve recording groups and holdout access rules from [validation](../VALIDATION-RULES.md).

## Local browser rehearsal • 17 December 2026

Ran the production web build from `d07d7d0` at `http://localhost:3001`, with a separate seeded PostgreSQL database and memory proof storage. The isolated harness used synthetic camera frames and a stub Gemini transport. Heartbeat timing was shortened for the rehearsal. Login, camera quality checks, guidance advice, uploads, fallback routing, verification rules and persisted attempt state used the app.

| Check | Observed |
| --- | --- |
| Mistake, then cover | Step 1 first displayed “Fix this.” The fully dark frame showed “Too dark.” A partially obscured look then requested an unobstructed view. The alert and speech transcript contained no “That’s fixed” message. |
| Insufficient photo | The explicit check asked for a clearer photo. The proof stayed pending, with zero approved steps. |
| Rejected photo | The explicit check showed the mistake and rejected the proof. The app stayed at step 1 with zero approved steps. |
| Fallback pass | A simulated primary outage selected the fallback. Both criteria passed, but the app asked for a retry and kept step 1 pending. |
| Primary pass | The explicit check approved and moved to step 2 with one approved step. A browser reload preserved that state. |

The rehearsal tab was left on step 2 with the camera off. The mock parts report did not distinguish the corrected and mistaken visible scenes, so this is not evidence that advisory guidance clears correctly after a real correction. A physical camera, actual model outage and real-photo accuracy remain untested. Local paths and logs are under `.turbo/audit/browser-rehearsal/`.
