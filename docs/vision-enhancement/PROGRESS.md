# Progress • 17 December 2026

- The original [functional baseline](BASELINE.md) remains pinned to `dcd11d8`. The earlier local Gemini stub repair remains in the original checkout. Its separate passing run does not change the submitted baseline.
- Research and evaluation design ran as separate read-only sessions. Their results are in the [shortlist](research/shortlist.md), [scorecard](evaluation/scorecard.md), [dataset template](evaluation/dataset-manifest.example.json) and [replay guide](evaluation/replay.md). The updated [24-hour plan](NEXT-STEPS.md) replaces the earlier eight-hour allocation.
- Executed the unchanged heartbeat harness on 151 synthetic samples over 60 simulated seconds. It emitted four looks for two synthetic changes and no evidence keyframes. Current-frame chronology passed in that trace. The 1.2 s action-end-to-look times are simulated. There were no model calls, JPEG processing or browser camera playback. Run logs are in `.turbo/audit/framework-replay/`.
- Reran focused existing suites in the enhancement worktree. The web scheduler, observer and overlay suites passed 57/57. API perception decisions passed 27/27. Those results do not replace end-to-end gate validation.
- Laboratory recordings and evaluator-only storage have not been supplied. Real recognition, tracking and guidance baselines, numerical margins and hidden final evaluation are pending. There is no active candidate or model installation.
- An independent read-only review checked the staged file scope, framework requirements and test logs before the documentation checkpoint.

## Round-two demo preparation

- Reconciled the supplied retrospective and technical audit against the repository. See the [run of show, judge brief and release gates](demo/README.md). These take priority for the rehearsal window. Keep perception candidates and release changes subject to the evaluation protocol.
- Public health responded OK. Runtime revision, model, quotas, live-camera rehearsal and labeled verification error rates remain open. Existing local checks passed 73/73 across five selected files. No production changes or new model calls.

## Round-two P0 regression fixes

- Reproduced both defects before changing the decision rules. The frontend returned “That’s fixed” for synthetic blocked or unconfirmed looks. The local API persisted a stub fallback pass as approved and advanced.
- Fixed the shared screen and speech advice and blocked fallback-only approvals. A passing retry from the configured primary model still advances. The evaluation script applies the same fallback gate. Reused the existing two-stage Gemini test fixture repair from the original checkout.
- Local results were 120 API unit, 109 web unit and 36 API end-to-end tests passed. Type checks and both application builds passed. A cached offline evaluation exercised both model roles with zero Gemini calls. Independent review checked the reproduction, persisted state and retry behavior. See [demo readiness](demo/readiness.md) and `.turbo/audit/p0/`. Physical-camera rehearsal and live-provider evaluation remain pending.

- Browser rehearsal at `d07d7d0` passed both P0 gates through the app with simulated camera input and a stub provider. An obscured, rejected or fallback-only check held step 1. The primary pass advanced to step 2 and survived reload. See [browser rehearsal](demo/readiness.md#local-browser-rehearsal--17-december-2026).

## Research sweep and lab handoff

- Reviewed the six supplied discussions and split independent read-only work among detection, tracking/spatial mapping, and procedural evaluation agents. Reconciled source claims with the repository and rehearsal logs in [vision bottlenecks and research](research/vision-bottlenecks.md).
- The new [capture and paired-experiment protocol](evaluation/vision-comparisons.md) separates capture, localization, tracking, evidence interpretation and approval. The first comparison holds model and frames fixed and varies image resolution, followed by a separate ROI comparison. Open-vocabulary detection and motion compensation are gated by the resulting failure diagnosis.
- The focused webcam-free rerun passed 49 API and 33 web tests. Logs are under `.turbo/audit/research-sweep/`. No lab clips were found in this worktree. No new model, checkpoint, paid call, or AR device was used. Published results and prior rehearsal evidence are included with their original conditions.

## Second research pass

- Reproduced late-look coverage inflation and future-frame selection in controlled replay fixtures. Also reproduced a false readiness cue after a part-identity swap and primary verifier approvals involving blank, conflicting or invalid-threshold synthetic input. No Gemini calls or webcam frames were used.
- Reconciled the findings with the [paired protocol](evaluation/vision-comparisons.md) and recorded their scope, the proof-race test still needed, deployment constraints and the next research controls in the [second-pass audit](research/second-pass-audit.md). Labeled lab recordings and target-phone checks remain pending.

## Pre-benchmark fixes

- Replay withholds evidence until the first frame is available, checks that selected frames are causal, and credits coverage only when the sampled frame follows the action and the look precedes the next marked action. On the synthetic fixtures, coverage went from 1/2 to 0/2 and the delayed clip's first look moved from 2.0 s to 3.2 s for a first frame at 3.0 s.
- Observation judge cache entries now match the complete judge input, including part names and evidence. Fallback judgments are excluded from reuse. Verification holds on duplicate mandatory answers, blank evidence and invalid thresholds. A result for a replaced proof cannot advance the step.
- Keep the [benchmark preflight](evaluation/vision-comparisons.md#preflight-before-scoring-e0) for recorded clips. Run fresh provider comparisons or prove saved answers match the exact input manifest before reusing them. The synthetic replay verifies timing, while labeled footage is still needed to measure accuracy.
## Autonomous checkpoint

- EVAL-01 now binds offline answers to exact inputs and rejects missing or mismatched responses without a provider call. Independent validation passed alongside local unit, replay and test-database regressions. See the [autonomous checkpoint](AUTONOMOUS-PHASE.md#checkpoint-and-handoff).
- The [physical backlog](evaluation/physical-validation.md) prioritizes the two observation cover paths and the recorded E0 capture. No matching source recordings or new real-camera evidence were available in this phase.

## Unattended cover regression

- The fresh rehearsal task is prepared at Step 1 with the camera off. No observation or verification requests were spent during setup. Keep all user-operated camera and pose checks deferred until the user returns after the exam.
- Added a deterministic heartbeat and advice regression that establishes a mistake, skips full darkness without sending a request, then handles a mocked uncertain response on partial cover without confirming a correction. It also checks that paused Watching sends no automatic looks. All 110 web unit tests passed. Live camera and model recognition remain physical validation items.

## Simulated tracking and overlay expiry

- At baseline `b7bd2cf`, two synthetic regressions showed that anchored and static graphics, including the readiness badge, could survive a frame stall and that an old static marker could survive while fresh frames kept arriving. The optical-flow tests for movement, part changes and occlusion passed.
- Live overlays now require frames from the active source, at most 500 ms since the last sample, and an observation from the current uninterrupted frame history. The default 10 s tracker history also bounds observation age. A gap clears anchors and prevents the previous observation from reappearing. Visibility guidance can remain on screen. The sampler prioritizes presented-frame callbacks and ignores repeated media times in its fallback.
- All 112 web unit tests and the web TypeScript check passed. The regression covers software timing and simulated pixels. Webcam and pose tests, target hardware timing, and tracking performance on real footage remain deferred until after the exam. No camera or provider requests were used.

## Simulated camera-only pan and target occlusion

- Held a target and independent reference fixed in a synthetic world. Across eight translated 160×120 frames, the rendered region stayed within two pixels per axis of its expected center and the target/reference separation stayed within two pixels per axis.
- Occluded only the target while the reference remained tracked and frames kept arriving. The target overlay disappeared, stayed gone after reappearance, rejected the pre-occlusion evidence, and returned on a seed from the fresh visible frame. The software checks passed without application changes. Real camera motion, geometry and pose testing remain deferred.
- All 114 web tests, the web TypeScript check, and lint for the changed test file passed. Zero webcam or provider requests.

## Simulated lookalike crossing

- Two identically textured targets converged across 160×120 frames. The tracked target became fully occluded, the other crossed its former position, and both later appeared separated. At baseline `4ced53b`, the tracker retained a confident identity for one participant through the overlap.
- The tracker now drops both identities when independently anchored, similarly sized boxes overlap by at least one quarter of the smaller box. Guidance from before that event is suppressed, and co-observed highlights are replayed together so an answer arriving late has the same guard. Explicit guide aliases can still share the same seeded object.
- The new tests passed for visibility before crossing, suppression during overlap and after reappearance, rejection of old evidence, a fresh separated seed, a delayed observation, an explicit guide alias, and repeated display labels with separate anchor IDs. All 118 web tests, TypeScript, and lint for the changed files passed. This is a conservative spatial rule for objects the system has anchors for. It cannot distinguish an unobserved lookalike or establish identity through completely hidden footage. Physical validation remains deferred. Zero webcam or provider calls.

## Simulated crossing with one seeded object

- In the failing fixture at baseline `0670072`, a seeded texture moved into overlap with an identical, unseeded foreground object. When only the foreground object remained, the tracker still returned an anchor over it. A second crossing direction already lost the track correctly.
- Anchor tracking now compares a motion-aligned, mean-removed patch with its seeded appearance. A substantial change invalidates the old scene, including its static overlays, and also rejects delayed results that would replay through that break. The tracked graphic stays hidden until a fresh observation. The existing two-anchor crossing behavior remained covered. Delayed observations that lose their anchor during replay also lose eligibility for static overlays.
- All 122 local web tests passed. The normalized appearance threshold is a conservative starting point. Swaps that produce no observable pixel change are indistinguishable by this guard, and the false-loss rate needs recorded or physical testing. No webcam, poses, or Gemini requests were used.

## Pixel-identical swap controls

- Simulated a known ambiguous overlap followed by two identity assignments. The separated frames were byte-identical whether the objects kept or exchanged identities. Both runs kept the overlay hidden and refused to reseed from the pre-overlap observation.
- In the no-cue control, the two objects exchanged identity between sampled frames without altering any pixels or preceding evidence. The tracker returned the same visible overlay as for an unchanged scene. No automatic suppression is possible from that pixel sequence alone. No application logic changed.
- All 124 web tests passed. No webcam, pose work, or Gemini requests were used. Physical validation remains deferred.

## Clearer-view prompt after overlap

- A detected overlap now displays an accessible prompt to separate the objects and look again. The hold suppresses spatial overlays and readiness badges while preserving visibility warnings.
- A fresh tracked target with clear guide evidence, or two agreeing post-overlap looks, can release the hold. A stale result, an uncertain result, or a fresh result with only an unrelated track leaves it active. The simulated crossing checks the prompt, the hold, and recovery on the intended target.
- All 124 web tests passed. The check uses synthetic pixels and model-result inputs. Pixel-identical swaps without a detectable overlap remain indistinguishable. No webcam, pose, or Gemini requests were used.

## Eight-hour vision mission readiness

- Verified all nine safeguards and ran both builds, 124 web tests, 121 API unit tests, 37 test-database tests and both synthetic replay fixtures.
- Implemented and exercised the offline 640/native frame export, paired manifests, exact-input report and bounded observation mode. Three simulated/browser smoke frame pairs and three Node tests verified tool behavior. Independent reviewers froze the pairing rules and inspected the implementation.
- [Mission plan and readiness report](EIGHT-HOUR-MISSION.md). Arduino footage and frozen physical annotations remain the dependencies for comparative recognition and cost results.

## Arduino automatic ROI follow-up

- Raised the isolated benchmark cap to 28 and carried prior use forward. Eight additional observation requests completed the saved R7 placement retry and two D7 paired crop comparisons. One D7 connection failure required an exact-input retry. Cumulative usage is 20 of 28, with all eight remaining reserved for verification.
- Manual R7 crop recovered the miss and the text placement check returned SATISFIED. Automatic crops from same-frame coarse D7 boxes improved both IoUs, 0.685→0.923 and 0.705→0.846, while presence and placement stayed correct. The automatic proposal abstained on the original R7 miss.
- Added an offline proposal and coordinate transform with focused tests. All six benchmark-tool tests passed. No live runtime or verification policy changed. Frozen labels and media stay in the private local intake. Promotion requires independent groups and an automatic strategy for targets without coarse localization.

## Reference-image ROI experiment

- Independently reviewed all three native-resolution Drive photos and used IMG_9003 as the primary geometry reference. Manufacturer and image searches found no verified public host-board or revision match.
- The offline matcher recovered R7 without a coarse detection, matched the prior D7 crop on one recording, and abstained on the second D7. Two synthetic negative controls abstained. Five observation requests were dispatched with zero verification requests. See the [reference ROI report](REFERENCE-ROI.md) for matched metrics and limits.

## Final prototype checkpoint

- The opt-in bounded heartbeat detail build passed independent web validation. The PCB PDF generated two steps and ran in the local browser. The recorded primary check encountered a network failure, the fallback rejected obscured evidence, and progress remained unchanged on reload. The edited demo and run evidence are in the [final prototype handoff](demo/final-prototype.md).

- Clearer recorded proof passed both PCB steps on one pinned primary verifier. The completed attempt persisted after browser reload. The [updated demo and replay evidence](demo/final-prototype.md#clearer-frame-retry-and-verified-completion) preserve the original rejection sequence. Two verification requests were used and five remain.

- The [contextual guidance checkpoint](demo/contextual-guidance.md) records the confirmed PCB suppression path and a clearer-view candidate that preserves pending confirmation. Ambiguous whole-object targets are suppressed. The completed demo and five-request verification reserve remain intact.

- A capped [browser guidance replay](demo/contextual-guidance.md#targeted-browser-replay-and-spatial-diagnosis) confirmed the pending-streak clearer-view warning. Recorded LK tests exposed tiny direct-anchor failures and showed what manually seeded parent regions can recover. The renderer now requires independent support for explicit destination arrows. Five verification requests remain.

## Publication check (VISION-HANDOFF)

The coordinator checked the working changes on top of 854e03f with local Vitest (123 API and 127 web), Node's offline vision scripts (14), and the API end-to-end suite (37 against an isolated PostgreSQL test database). All 301 tests passed. Both application TypeScript checks passed. These checks used mocked or recorded evidence. Live camera performance and physical placement still require independent review.
