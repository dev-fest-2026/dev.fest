# Judge Q&A and evidence notes

## Numbers suitable for a slide

| Claim | Conditions |
| --- | --- |
| 6.9 → 1.5 s median action-end-to-next-look delay, 5 → 1 mid-action looks | Clip 2, saved-frame scheduler replay with fixed 3 s mocked model answers. The scheduling run used 12 → 18 total looks, so this comparison does not show fewer total calls. [Replay results](../../visual-perception/PERCEPTION-EVALUATION.md) |
| 44/46 → 8/46 no-action pairs incorrectly flagged | Tolerant pixel-change comparison on one recorded clip. Slow drift still flagged 63/98 pairs in another slice. These are pairs, not model requests. [A/B detail](../../visual-perception/PERCEPTION-EVALUATION.md) |
| 10/15 → 14/15 scored states with earlier keyframes | One Flash Lite comparison, same 18 looks and 15 scored frames. A separate run gave 9/14 → 12/14 and other repeats were less conclusive. This supports reporting the experiment, not a universal accuracy improvement. [Original comparison](../../visual-perception/HEARTBEAT-EVIDENCE.md) · [Repeats](../../visual-perception/PERCEPTION-EVALUATION.md) |
| 9.5 s vs 1.3 s response latency and 14.3 vs 2.3 false readiness cues per 100 reports | Flash Lite baseline vs gated Live with 1 fps history on clip 2, one run vs two. Flash Lite was under high demand. These are experimental replay results and advisory false cues. [Live comparison](../../visual-perception/EXPERIMENT-GEMINI-LIVE.md) |
| 82/176 → 3/176 late or lost reports | Live context trimming test, with new false “all met” behavior near video restarts. Say it improved report delivery under those conditions. [Long session experiment](../../visual-perception/EXPERIMENT-GEMINI-LIVE.md) |
| 26/26 selected still-image cases; one 5/5 finger-task run | Two stages on 13 hand stills twice. The five approved steps came from a separate physical run. Neither is an estimate of physical assembly completion or verification accuracy. Arduino work used a simulation screen recording and remained incomplete. [Spatial experiments](../../spatial-guidance/README.md) |

For the main presentation, use the first two results and one real demonstration. Keep the other measurements for Q&A. The rehearsal plan holds open false acceptance, false rejection, real guidance latency, task completion rate and cost at scale. Report a denominator and mode for any new measured finding. Keep historical numbers attached to their own clips and configurations.

## Questions and concise answers

| Question | Answer |
| --- | --- |
| Why use GuideLens when Gemini Live exists? | “GuideLens adds a reviewed workflow, camera-checkable criteria, evidence scheduling, task state and recorded verification. Gemini provides visual and semantic reasoning inside that workflow.” |
| How do you tell camera motion from object motion? | “We use a tolerant comparison and wait for changes to settle. We measured fewer false triggers on one clip. Camera drift still causes mistakes, so we use a stand for the demo and suppress uncertain cues.” |
| Why use the hybrid design? | “The heartbeat decides when evidence is useful. Live is an optional observer and can fall back to image-based observation. A separate check uses its own evidence and rules before progressing.” |
| Why not replace it with MediaPipe, YOLO or OpenCV? | “MediaPipe Hands tracked 184 of 190 sampled frames in one offline clip, but it covers hands. Optical-flow scheduling used more looks on our camera-only examples. We use optical flow for a narrower job, anchoring overlays between looks. A new detector needs a measured advantage on our components.” [MediaPipe and tracking experiments](../../spatial-guidance/README.md) |
| What happens if the model is wrong or unavailable? | “The app distinguishes advisory readiness from the explicit verification result. Required checks and manual confirmations gate advance. A failed model call returns an error. A model can still misread evidence. The submitted verifier can accept a qualifying fallback result. On the locally tested enhancement branch, a fallback pass holds the step and asks for a primary-model retry.” |
| What are the false acceptance and rejection rates? | “We have code tests and controlled perception experiments. We have not measured verification error rates on a labeled photo benchmark for the pinned demo setup.” |
| Can it use an unfamiliar manual? | “PDF ingestion drafts criteria with references for human review. We tested a text manual and a diagram manual. Small, ambiguous or occluded details remain difficult.” |
| What about old proof photos and safety? | “The current proof path does not establish fresh capture in all cases. This is a supervised training aid. We would use fresh evidence and human sign-off for consequential tasks.” |
| Which model and hosting are in use? | “The checked-in heartbeat path defaults to Flash Lite. Verification defaults to Flash with Flash Lite fallback. Live is optional and must be confirmed in the running demo. The repository config shows Cloud Run, PostgreSQL and Firebase Hosting. We check deployment metadata before naming the active model versions.” |
| How much does it cost and how does it scale? | “Calls are event-driven. We would measure calls, tokens, retries and cost per completed task for the pinned model config. We have no verified hourly customer cost or concurrent-user capacity at scale.” |
| What is the business value? | “We aim to reduce instructor interventions and catch errors earlier. We would measure retries, rework and time to complete in a pilot. We have no field ROI result yet.” |
| How is this different from conventional AR? | “It creates a reviewable workflow from a manual and checks evidence against each step. Our current overlays are best-effort cues without a persistent 3D map.” |
