# First-lab capture and paired experiments

Use the [scorecard](scorecard.md), [replay guide](replay.md), and [research evidence](../research/vision-bottlenecks.md). The research phase ends with a ready protocol. No model benchmark is implied by the citations or the existing deterministic suites.

## Capture once

| Priority | Record | Ground truth |
| --- | --- | --- |
| First | An unfamiliar tabletop task and one correct complete performance | Manual revision, visible objects, physical instances, planned actions, actual actions and resulting state |
| First | Wrong lookalike, omitted part, premature or wrong placement, then correction | What makes each state wrong and the first frame where that is visually verifiable |
| First | Same small component wide, close, and at an oblique angle. Include absent target and similar distractor | Native pixel size, visibility, correct identity, box or point, reference image provenance |
| First | Four motion conditions: neither, camera only, part only, and both. Include a moving camera over a stationary target | Camera motion interval, true part position relative to surface, tracking identity |
| Next | Occlude then reveal the same part. Add two lookalikes, one exiting and returning | Occlusion start and end, track identity, expected loss and reacquisition |
| Next | Camera cover after a live mistake and alternate view of an ambiguous state | Visibility decision, whether an API call happened, exact cue or speech, step before and after |

Prefer original 1080p at 30 fps or better if readily available. Keep original presentation timestamps and rotation. Record two or three independent complete runs if possible, plus short 10–30 s clips for individual failures. Keep capturing entirely separate performances as data allows. With only a few groups, describe results as exploratory. For a ring test, label explicitly whether the target is a physical ring or the ring finger and include realistic confusers. For circuit examples use an unpowered setup. Record only with permission, with an uncluttered view and no unnecessary faces or identifiers.

Annotate each relevant event with onset, physical completion, and first visibly verifiable timestamp. Annotate full-frame box or point, instance ID, visibility, reference ID and eligibility. Separate unknown from truly missing. If possible use a calibration mark outside the detection crop to score stationary world alignment. Keep all simultaneous angles, trims, crops and keyframes of one performance in the same split. Use the [manifest template](dataset-manifest.example.json) and keep source media, labels and final holdout under evaluator-controlled access.

## Preflight before scoring E0

Run the synthetic timing fixtures and keep the failed traces visible until the harness is corrected. Require zero future-frame reads, nonempty chronological inputs, valid event and visibility windows, and distinct counts of in-window, late and missed looks. Bind saved answers to the evaluated model, exact media, references and context. Report missing evidence and provider errors against all planned cases as well as answer-conditioned results. The [second research pass](../research/second-pass-audit.md) documents the fixtures, the verifier checks and experiments for resolving specific bottlenecks.

## Order of experiments

| ID | Paired comparison | Evidence for next decision |
| --- | --- | --- |
| E0 | Current GuideLens, frozen observer mode, model and settings. Replay only chronological inputs and record provider failures separately. Start with the clips most likely to fail | Baseline per-session counts, frame age, first cue, step verdicts, latency, costs and missing data. A simulation timing pass measures the scheduler only |
| E1 | Same frame and Gemini model at 640 px, then a larger full frame. Then native-pixel ROI with full-scene context as its own comparison | Recall by object size and false positives on absent/decoy cases. Check whether gains survive cost and latency. If full-frame resolution closes the gap, defer a new model |
| E2 | YOLOE text vs independently sourced and boxed image reference, same checkpoint, same full frames, tracking off. Optional YOLO-World text comparator or Grounding DINO offline reference if a question remains | Recall, false positives, latency and cold reference setup. Keep references away from held-out clips. Run warm/cold tests on the target runtime before claiming realtime |
| E3 | Freeze detector boxes. No tracker vs current browser anchor baseline vs ByteTrack vs BoT-SORT with compensation off and on. Test optional re-ID as a separate change | False motion per camera-only interval, drift p50/p95 in normalized frame or tabletop coordinates, ID switches and reacquisition rate/time. Stop if compensation increases object-only errors. Consider point or mask trackers only for measured failures |
| E4 | Replay advisory object evidence into the existing observer with the same labels and pinned model. Explicitly verify on fresh proof in separate negative/positive checks | Measure event-to-correct-cue, missed cues, calls/tokens, and verification outcome including unavailable. Keep the primary-only gate and check persisted position |
| E5 | Device-only WebXR feasibility with the same stationary target. Probe reference space, anchor support, relocalization, camera pixel access, browser overlay alignment and fallback | Use only if E3 shows residual positional drift that matters. Stop if camera access, supported phone/browser, or acceptable drift is unavailable |

Change one major factor per comparison. Pin model version, threshold, input and reference hashes, hardware/backend and decoder, preprocessing, frame timestamps and config. Compare on identical clips and pair by independent performance. Online code may only use present/past images. Measure preprocess, inference, tracking, rendering and provider time separately. A small ring or part can fail at capture, the detector, association, the judge, or the UI. Log each boundary, observed state and expiry so the failure can be assigned. CPU smoke results on this laptop do not establish mobile speed. Measure warm p50/p95, memory, and sustained runtime on the intended phone before proposing deployment.

## First live check after capture

Start automatic watching off, use manual looks to confirm the wrong pose while holding still, then fully cover the lens before a single next look with observation capacity still available. Record the camera and visible cue together, any emitted speech, the request delta and persisted step. A **Too dark** response with no provider request demonstrates the local quality gate. An **Uncertain** response with a completed provider look demonstrates the cloud visibility path. A budget stop or a stale prior user pose establishes neither. Require no **That’s fixed** confirmation from a blocked view and zero unauthorized advances. Keep the completed verification rehearsal separate.

Frozen criteria belong to the evaluator. Set measurable minimum improvements after E0, including enough remaining capacity for checks. Spend no live calls on training experiments while the basic inputs and labels are missing. Record positive and negative results in the same format.
