# Contextual guidance checkpoint

The [verified PCB demonstration](../../../.turbo/audit/final-demo/GuideLens-PCB-final-demo.webm) remains the presentation checkpoint. Both steps passed a primary Gemini verifier in the clearer-frame retry. This change is confined to advisory perception and guidance presentation in the enhancement worktree.

## Confirmed failure and candidate

The recorded wrong-site observations took 5.690, 4.385 and 3.838 seconds. Their candidate phases were MISTAKE, UNCERTAIN and MISTAKE. The first and third observations named different wrong sites. The final look was marked moving and its guide was dropped. The public phase remained IN_PROGRESS with no spoken corrective cue. The moving mistake still needed three matching looks and the streak had two. The inconclusive look preserved the pending streak but gave the user no way to improve the view. Those logs cannot establish track drift or preview mapping error, since no eligible spatial cue was emitted.

The controller now publishes a current clearer-view warning in that pending case. The unclear observation neither increments nor clears the pending streak. It carries no highlights, spatial guide or correction. Identical consecutive warnings preserve the same screen/voice advice object, preventing repeated speech. A whole-object target must now match exactly one reported object with explicit PRESENT status before its coordinates enter the guidance pipeline. This removes first-match placement when a name is ambiguous. These focused corrections do not change the motion threshold or the verifier.

| Check | Before | Candidate |
| --- | --- | --- |
| Inconclusive look while mistake/readiness is pending | No clearer-view message, pending streak held | Clearer-view message, pending streak held, zero spatial cues |
| Two identical warnings | New advice object on each repeated message | Same advice object, no second speech trigger |
| Duplicate same-name object reports | First matching object's box could be selected | No object placement |
| Valid fresh confirmation | Existing threshold and outcome | Same threshold and outcome |

The candidate results were obtained with deterministic observations. The regression cases include a hand-gesture workflow and prior camera-only pan, occlusion, lookalike and fallback tests. The verified PCB run is separate real-model evidence and does not include this new warning behavior.

## Technology decisions

Gemini remains the semantic observer. Bounded detail capture is still available on the existing heartbeat observer. Adaptive ROI, reference homography and OpenCV.js landmark reuse remain offline. The two positive replay windows showed four reused crops covering the LED in one window and no usable seed in the tighter view. The existing TypeScript Lucas–Kanade tracker and Canvas renderer already handle tracked object regions, mirroring, stale suppression and clearer-view holds. Tests cover camera-only motion and identity ambiguity. The current two-stage model bridge supplies no destination point. A future install arrow needs separately grounded source and destination evidence and independent endpoint tracking. Translating a destination with a moving source would shift the arrow off the intended location.

The [original mission](../EIGHT-HOUR-MISSION.md), [prior research](../research/shortlist.md), and [hybrid evaluation](../HYBRID-ROI.md) informed the freeze. YOLOE, Grounding DINO, TAPIR, CoTracker, SAM 2 and MediaPipe have no measured advantage for this failure on the demo hardware and were left out of the candidate. There is no new measured gain in PCB localization, drift, model latency or model accuracy from this change. A paired live observation run with the same source frames is needed before showing the candidate warning as a real-model PCB result.

## Budget and evidence

The local ledger remains 44 out of 49. All five remaining calls are reserved for verification, so there is no live observation headroom in that configuration. Local tests did not use Gemini. A separate explicit observation allowance is needed for a new live replay. Ask for a nonproduction key through local configuration only if the existing provider project is quota-limited, unavailable or unauthorized. Replacing a key alone does not alter the local cap. Keep the existing demonstration video for presentation until there is genuine new application footage.

## Gemini PCB observation replay

A separate service continued the cumulative ledger from 44 of 49 with a cap of 61 and a verification reserve of five. The resulting twelve-call observation allowance was used by six two-stage Gemini 3.1 Flash-Lite looks. The run made zero verification requests, left the replay attempt on D7 with zero approvals, and left the earlier completed demonstration intact.

| Recording timestamp | Intended condition | Public response |
| --- | --- | --- |
| IMG_9955 22.710 s | Empty D7 with other LEDs | Uncertain, no message on the first look |
| IMG_9955 8.203333 s | Hand obstruction in a separate excerpt | In progress, unconfirmed mistake candidate |
| IMG_9955 22.510 s | Empty D7 with other LEDs | In progress, unconfirmed wrong-site candidate |
| IMG_9955 22.910 s | Empty D7 with other LEDs | Not started, structured MOVE proposal for the clear domed LED, no destination |
| IMG_9956 10.365 s | LED at D7 | Uncertain, placement context missing |
| IMG_9956 10.565 s | LED at D7 | Uncertain, requested a view showing the LED, RTC header, corner mounting hole and D7 marking |

The clearer-view cue surfaced on the ordinary second uncertain look. This run did not exercise the new warning branch for uncertainty during a pending mistake or readiness streak. The hand-obstructed look was classified as a moving mistake candidate and stayed unconfirmed. No confirmed Fix this cue, correction confirmation, tracked browser overlay, spoken message or destination arrow was observed. The MOVE proposal was returned by the API. Its placement and tracking were not validated.

The [updated demo](../../../.turbo/audit/final-demo/GuideLens-PCB-guidance-demo.webm) keeps the original rejection and verified completion. The appendix shows genuine app API responses and their exact source frames, labeled as selected recorded stills. The test used current frames in scenario order, which jumps between excerpts, with no previous-frame history. It supplies no evidence about continuous camera movement, browser rendering or speech. The selected frame fingerprints, responses and provider logs are in the private final-demo audit folder.

## Targeted browser replay and spatial diagnosis

A new loopback-only test process carried forward usage 56 with a cap of 67 and five verification requests protected. Three manual looks on the moving wrong-site excerpt of IMG_9955 used requests 57–62. The observed public phases were IN_PROGRESS, UNCERTAIN and IN_PROGRESS. The inspector saw the browser warning asking to frame the D7 marking, clear LED, RTC header and mounting hole together. The pending mistake streak was still at one when the warning appeared, which exercises the new clearer-view branch with real Gemini. The first and third looks named different alternative sites. The last was an unexpected mistake candidate with count two, below its three-look threshold. Three guide proposals were dropped before a dependable LED highlight was available. There was no confirmed Fix this cue or tracked LED arrow. The attempt stayed at Step 1 with zero approvals. No verification request was sent.

The [browser-guidance edit](../../../.turbo/audit/final-demo/GuideLens-PCB-browser-guidance.webm) adds only the actual browser warning excerpt and retains the earlier rejection, primary approvals and completion. Original videos remain separate. The local recording inventory had no genuine non-PCB clip to add. Earlier hand-gesture results and the synthetic motion clip are useful engineering evidence, but neither is presented as new camera footage.

### Recorded local tracking comparison

Replayed the 17 previously labeled native D7 frames from IMG_9950 and IMG_9956 through the existing TypeScript Lucas–Kanade AnchorTracker at its normal grayscale dimensions, at about 5 Hz from the available sampled frames. This is sparser than the browser's approximately 10 Hz sampling. The first frame's manual LED box seeded each lane. The second lane added a manually chosen larger neighboring board region at the same timestamp via the existing seedWithin path. The center errors below are in native image pixels against the manual LED-box center, for post-seed frames where the track stayed visible. The fixture coordinates are private and are not used by the product.

| Recorded window | LED-only track | LED via board region | Compared with frozen first box |
| --- | --- | --- | --- |
| IMG_9950, nine frames | Seeded, lost on the first subsequent frame | 8/8 post-seed tracked, median error 12.3 px, maximum 20.5 px | Static maximum error 110.0 px |
| IMG_9956, eight frames | No seed on first frame | 1/7 post-seed tracked at 8.0 px error, then lost | Motion reached 94.2 px from the seed |

The existing flow can carry a trustworthy target under camera motion when it has a viable parent region. Direct tiny-component seeding and the tighter changing view remain unreliable on these samples. These tests do not establish whether a real model can consistently supply an eligible seed or whether the tracker follows a component moved independently of its parent. Existing synthetic regressions cover mirroring, occlusion, stale observations, and lookalike crossings.

### Destination and renderer separation

Reference registration can project a named footprint even while it is empty, because it fits surrounding board landmarks. The earlier empty-D7 crop supplied useful context, but its independent destination pixel error was never measured. The same matcher could not seed on any of eight sampled tight positive D7 frames. Detection crops help refine a localized component, while hybrid ROI can consult a registered footprint when a component is missed. Crop coverage alone does not validate a destination point or prove current placement. Both ROI modes remain offline.

The current Gemini bridge supplies a named source and motion, plus separate mistake evidence and correction text. It sets both normal guide and mistake goals to null. Therefore MOVE guidance cannot provide a destination arrow even when source tracking is excellent. The renderer also previously projected both ends of an explicit arrow using the source transform. It now requires a separately tracked, uniquely supported destination for explicit goals, and updates each endpoint independently. An absent, ambiguous, stale or lost endpoint suppresses the arrow. Existing self-relative raise and lower arrows retain their behavior. The endpoint fixture confirms the source can shift +100 normalized x while the destination shifts −10, leaving exactly the destination's own transformed point. This is a tested renderer contract, with no new Gemini prompt or production registration integration.

A future integrated destination needs an explicit semantic name, validated current geometry, independent endpoint tracking, and an abstention path when either piece of evidence is unavailable. The completed verification workflow and main remain protected.

## Offline D7 destination arrow

The [offline adapter](../../../apps/web/scripts/registered-arrow.ts) feeds the two-anchor renderer with the existing source tracker and a separate D7 destination fresh from reference registration. Current-frame registration supplies the destination box. The source transform can move the arrow tail independently. The arrow is omitted if the source is lost or stale, the destination is invalid or from a different timestamp, or the source tracker requires a clearer view. The app runtime does not invoke this adapter.

| Replay case | Checked result |
| --- | --- |
| IMG_9943, 14 camera-motion frames, loose LED and empty D7 | With manual per-frame source positions to isolate the destination, 13 frames produced an arrow. The projected box center was 12.8 px median and 22.0 px maximum from the visually labeled D7 site at 1920×1080. The arrow hid on the registration failure at 2.718333 s. |
| IMG_9943 with the actual source tracker | The loose LED failed to seed, both directly and with an experimental manually selected work-surface context. The complete arrow stayed hidden in all 14 frames. |
| IMG_9955, wrong-site LED and empty D7 at 22.710 and 22.910 s | A manually initialized board-region anchor kept the LED source tracked on both frames. An arrow rendered on the first and hid on the second when destination registration failed. The first endpoint was about 38 px from the manually marked D7 site. That error is too large to present as precise pad guidance. |
| IMG_9955, five hand-obstructed frames | No registration or arrow, even with a known source supplied to isolate destination loss. |

The tested IMG_9003 annotation was originally drawn for cropping the LED body. The LED in that reference protrudes above the board, whereas the destination lies on the board plane. Board registration can be valid while the center of that projected crop misses the insertion point. A comparison using a manually marked empty D7 reference from IMG_9943 fell below the feature-match gate for both tail samples of IMG_9955. It did not provide a replacement. The benchmark used previously reviewed recordings of one board, sparse timestamp samples and approximate manual labels. A planar destination annotation that registers reliably on independent views remains a prerequisite for release.

The focused adapter test covers separate endpoint transforms and hides after source loss, destination loss, stale destination input or stale source history. All 126 web tests and TypeScript passed. No provider calls were issued, all five verification requests remain reserved, and the completed demo and main were left untouched.

### Planar D7 pad midpoint follow-up

The D7 destination is now a separate board-plane point. I marked both exposed pads in IMG_9955 at 22.710 s, took their midpoint, and back-projected it through the accepted homography into the existing IMG_9003 reference. This preserves the stronger reference for landmark matching and removes the raised LED crop center from the arrow calculation. The reference matcher projects the point independently of the crop and returns no endpoint if the point is invalid or off-screen. The offline arrow requires a current projected point. It has no crop-center fallback.

| Matched replay | LED crop center error | Board-plane midpoint error |
| --- | ---: | ---: |
| IMG_9943, 13 scored frames across a moving view | 12.8 px median, 22.0 px max | 9.5 px median, 11.7 px max |
| IMG_9955, 22.310 s | 34.7 px | 2.5 px |
| IMG_9955, 22.510 s | 34.9 px | 2.6 px |

The IMG_9955 calibration frame was excluded from scoring. Its two scored neighbors are same-clip checks. IMG_9943 is a separate recording of the same board and uses approximate footprint labels where both pad centers are not fully visible. The endpoint improved on 11 of the 13 paired IMG_9943 frames. That comparison used labeled source positions to isolate destination accuracy. The production small-object source tracker still did not seed the loose LED there.

With the tracked LED source on IMG_9955, the complete arrow rendered on both scored frames. It hid at 22.910 s when registration failed even though the source track remained available. It also hid through five hand-obstructed frames and in stale-destination and source-loss controls. The point and arrow remain offline. No Gemini calls were made and all five verification requests remain reserved.

### Loose LED source tracking follow-up

The standard tracker ranks candidate corners across the whole image before filtering to the source box. On the 14 sampled IMG_9943 frames it could not seed the loose LED, including a resolution-only sweep through 640×360. I added an opt-in seed mode that ranks corners in a crop of the source region and maps them back to frame coordinates. The crop has enough border to compute the existing Shi–Tomasi feature window. Existing point-count, tracking, appearance, identity and observation-age gates still apply. The browser default remains unchanged.

At 640×360 the local mode acquired the source from the same initial manual box and kept it tracked through all 14 moving frames. The 160×120, 320×180 and 480×270 local modes could not seed it. The successful configuration was selected on this clip, so this is development evidence. The tested replay cadence was approximately 5 Hz. Median local tracker update was 12.3 ms on this host, excluding decoding, initial seeding, reference registration and rendering.

| Replay | Full-arrow result |
| --- | --- |
| IMG_9943, loose LED and empty D7 | Visible on 13/14 sampled frames, up from 0/14. On the 12 visible post-seed frames, source error was 3.3 px median and 5.6 px max. Across 13 visible frames, destination error was 9.5 px median and 11.7 px max. The arrow hid at the registration failure, then returned after valid fresh registration while the source track was still good. |
| IMG_9955, wrong-site LED and empty D7 | With a direct source seed in the new mode, both scored frames produced an arrow. Destination errors were 2.5 and 2.6 px. The separate calibration frame was excluded from accuracy scoring. At 22.910 s the arrow hid when destination registration failed, even though the source was still tracked. |
| Source-only occlusion control | A synthetic cover applied only to the recorded loose LED dropped the source track and hid the arrow while D7 registration stayed valid. When the source pixels returned, the arrow stayed hidden without a fresh source seed. |
| Recorded hand obstruction | No arrow throughout the five-frame window where destination registration could not establish adequate board support. |

This validates propagation from an initial labeled source box, with no new semantic acquisition, identity recovery or release claim. The recordings use a single board and primarily show camera movement while the loose LED stays on the paper. All 127 web tests and TypeScript passed. The experiment used zero Gemini requests, keeps all five verification requests reserved, and leaves the completed demo and main untouched.

### Browser replay with a real Gemini source seed

The loopback replay harness is off by default. The run button is disabled without `?experimentalArrow=1`. When enabled, the browser uses GuideLens's real AnchorTracker, two-anchor adapter and Canvas renderer. The fixture supplies the exact recorded JPEG frames and matching independently precomputed board registrations. It does not use the production camera or verification route.

One Gemini 3.1 Flash-Lite observation on the hash-frozen full IMG_9943 frame at 0.500 s returned one certain loose clear LED with normalized box `[363,143,417,178]`. The browser seeded the 640×360 local-feature tracker directly from that box, with no hand correction or padding. The manual frame labels were used only for scoring. Per-frame canvas pixels were inspected for actual arrow strokes.

- The arrow painted on 13 of 14 recorded frames. Source error was 9.2 px median and 13.9 px maximum. D7 destination error was 9.5 px median and 11.7 px maximum in 1920×1080 coordinates. The initial Gemini seed center was 9.6 px from the manual source center.
- At 2.718333 s D7 registration dropped while the source stayed tracked. The arrow cleared and returned on the next available valid registration at 2.901667 s.
- The synthetic source-only cover dropped the source while D7 stayed registered. The overlay stayed empty when the LED pixels returned without fresh semantic evidence.
- One observation request advanced the ledger from 62 to 63 of 69. Zero verification requests were sent. All five verification requests remain reserved, with one unused observation slot.

The fixture, raw model result and per-frame browser checks are in the private `.turbo/audit/final-demo` folder. To rerun without another model call, serve the prepared fixture using `node .turbo/audit/final-demo/gemini-browser-arrow.mjs` and open `http://127.0.0.1:3211/?experimentalArrow=1`. This validates one camera-motion sequence after one successful detection. It leaves live in-browser registration, independent physical LED motion, and generalization to other boards untested. The completed demo and main remain untouched.

### Runtime registration and fresh source reacquisition

The browser replay at `127.0.0.1:3212/?experimentalArrow=1` uses the original successful Gemini source seed and replaces the destination table with OpenCV.js registration in a dedicated worker. The worker receives the current displayed bitmap, computes fresh registration or revalidates landmark flow, and returns only current-frame destination geometry. The flag is off by default. The earlier precomputed experiment still runs independently on port 3211.

The browser painted both the arrow and source highlight on 13 of 14 recorded IMG_9943 frames. Median and maximum native-pixel errors were 9.2 and 13.9 at the source, and 11.0 and 14.9 at D7. Fresh registration took a median of 1.40 s over four calls, and accepted reuse took 32.7 ms over eleven calls in this run. This includes worker-side grayscale preparation and excludes model time. One failed registration after attempted reuse took 1.39 s and hid the arrow. The experiment freezes the replay frame while awaiting registration or a fresh detection, so these timings do not establish live camera responsiveness.

| Replay event | Runtime result |
| --- | --- |
| Destination lost at 2.718333 s | Source remained tracked, arrow hid, and the cue asked for the D7 area and landmarks. |
| Destination recovered | Arrow and highlight returned using the still-valid source anchor. |
| Source-only synthetic cover | Destination stayed valid, arrow and highlight hid, and the cue asked for a clearer LED view. |
| Source reappeared | The old anchor stayed lost. A single fresh observation, requested from the browser, used the full frame and a 256×256 native crop chosen from the previous model box. The result was bound to the exact replay frame hash and its coordinates were remapped to the full frame. It seeded a new anchor and restored the arrow. Model latency was 2.089 s, browser wait about 4.0 s. |

The normal selection and clearer-view cues use the same state that gates the arrow and highlight. The harness can send that text to the browser speech engine. The [recorded contextual demo](../../../.turbo/audit/final-demo/GuideLens-runtime-contextual-arrow.webm) shows actual worker output and Canvas guidance in a separate replay. Its captions show the actual guidance text, with the saved genuine Gemini reacquisition response replayed for capture. Audio output quality, production workflow integration and proactive mistake correction are still unverified. The crop helped target the reacquisition request, but no paired baseline on the same frame establishes a precision gain.

The existing public runtime is untouched. No genuine local non-PCB recording was available for this experiment. The eight offline and 127 web tests passed, including synthetic motion, hand guidance and stale/loss guards. The run used one fresh observation request and zero verification requests, moving the ledger from 63 to 64 of 69. All five remaining requests stay reserved. The previous successful browser experiment, completed PCB demo and main are unchanged.
