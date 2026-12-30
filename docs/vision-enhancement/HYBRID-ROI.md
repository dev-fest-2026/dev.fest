# Hybrid adaptive ROI experiment

The offline selector accepts a named target and an optional registered reference footprint. It uses only current evidence and can make one detail request after a full-frame observation. Neither the reference photo nor prior Gemini findings are sent as current evidence. This experiment does not run in the application or change the verifier.

| Current evidence | Observation path |
| --- | --- |
| Camera blocked | Abstain without a model request |
| Reliable registration predicts a small footprint | Send full-frame context and its native detail crop in one visual request |
| No qualifying reference before the initial look | Read the full frame |
| Full-frame read uniquely identifies a large, confidently visible target | Keep the full-frame result |
| Full-frame read uniquely identifies a small, confidently visible target | Request a native crop from its detected box |
| Full-frame read is unresolved and registration is reliable | Request a native crop from the footprint |
| No reliable crop or detail budget | Keep the full-frame evidence and its uncertainty |

Confidence uses the existing good-visibility, presence and explicit certainty fields. It excludes fallback and ambiguous detections from the detection-crop path. The exploratory size threshold is an 80 px shorter side at the observer's 640 px width. This is a configurable threshold, with no assumption of calibrated confidence. A direct reference crop uses the same number of inference stages as full-frame observation. A detection crop can add one stage. Neither path performs verification.

## Registration reuse

The [selector](../../apps/api/scripts/hybrid-roi.mjs) tracks inlier landmarks forward and backward, refits a homography from the original reference landmarks, and reapplies the existing checks for spread, agreement and valid projection. It refreshes after 1 second or a frame gap over 300 ms. It invalidates eligibility on duplicate or reversed times, source or size changes, and blocked frames. A failed track triggers fresh matching where a current frame is eligible. Reuse is bound to the reference and target in the session and assumes the caller creates a new source ID for input orientation changes. [OpenCV pyramidal Lucas–Kanade](https://docs.opencv.org/4.x/d4/dee/tutorial_optical_flow.html)

## Independent replay

An independent reviewer inspected exact decoded frames before Gemini scoring. The two held-out takes were separate uploads of the same physical PCB used to develop the existing method. `IMG_9943` shows camera motion and an empty D7 with a loose LED off the board. `IMG_9955` shows a hand crossing the board and, at 22.710 s, empty D7 pads with clear LED distractors at other sites. This is negative evidence for visible D7 placement. The footage does not establish individual LED identity, polarity, continuity or solder quality. The fixed replay windows were 0.5–3.1 s for `IMG_9943` and 1.6–2.6 s, 7.8–8.6 s and 21.9–22.9 s for `IMG_9955`, at approximately 200 ms intervals. Comparisons used exact decoded frame times, the existing frozen IMG_9003 reference, and hashed native JPEGs.

| Take | Frames | Fresh-only accepted | Adaptive fresh / reused / abstained | Median local ms adaptive / fresh-only | Median projected-box agreement on shared reused frames |
| --- | ---: | ---: | ---: | ---: | ---: |
| IMG_9943 | 14 | 12 | 3 / 10 / 1 | 5.4 / 358.3 | 0.656 IoU, 9 shared |
| IMG_9955 | 17 | 5 | 4 / 1 / 12 | 777.4 / 776.3 | 0.910 IoU, 1 shared |

On successful reuse, paired local median times were 4.7 vs 360.8 ms on IMG_9943 and 12.0 vs 784.5 ms on IMG_9955. The hand-obstructed middle window produced five abstentions. Both synthetic blank continuations rejected the crop. Fresh registration is a geometric comparator, so agreement is not localization accuracy. On IMG_9943 one reused registration succeeded when fresh matching abstained, and the other reused boxes had variable agreement with fresh matching. These data demonstrate local latency savings when tracking succeeds and show why the reference cannot supply semantic evidence. IMG_9955 showed no overall latency improvement. Decoding and provider calls were excluded from the geometry timings.

The reusable tracking candidate should remain offline pending manually scored target coverage throughout motion and evidence from a distinct board or capture session. Historical recognition measurements for successful placement and detector-based cropping are in [the reference ROI report](REFERENCE-ROI.md). The proposed selection thresholds were not tuned against the held-out geometry results.



## Gemini observation comparison

The frozen provider comparison used Gemini 3.1 Flash-Lite on two independently labeled negative frames. The full arm sent a 640 px JPEG. The hybrid arm used that same full-frame context with a native crop from the exact current frame. Each arm ran one visual read and the existing evidence judge. Both hybrid cases used a fresh registration. Provider timing excludes registration. Tokens include both inference stages.

| Frame and visible truth | Full-frame criterion | Hybrid criterion | Provider wall time full / hybrid | Requests full / hybrid | Tokens full / hybrid |
| --- | --- | --- | ---: | ---: | ---: |
| IMG_9955 at 22.710 s, empty D7 with other installed LEDs | SATISFIED, false positive | NOT_YET | 6.021 / 2.953 s | 2 / 2 | 2,912 / 4,027 |
| IMG_9943 at 0.500 s, empty D7 with LED loose on paper | NOT_YET | NOT_YET | 3.379 / 4.524 s | 2 / 2 | 2,930 / 4,017 |

Visible placement correctness was 1/2 for full-frame and 2/2 for hybrid. Full-frame reported a present D7 LED in both negatives, including the off-board LED that it correctly rejected for placement. Hybrid reported no installed D7 and returned no object box for either. The negative set has no true installed target for computing positive recognition recall or localization IoU. Target localization on recorded motion, the detection-based arm on new positive cases, and semantic performance under partial obstruction remain unscored. Historical positive results and detection-crop evidence are in the linked reference report. Model latency changed in opposite directions across the two comparisons and token usage increased about 38% on these inputs. Eight actual observation requests moved the cumulative ledger from 25 to 33 against a cap of 41. All eight verification requests remain reserved, and no task was advanced.

Private replay artifacts and runners are in the worktree's ignored `.turbo/audit/hybrid-roi` folder. The geometry table reports the initial sequential replay. A repeat around concurrent local activity showed medians of 6.0 vs 376.3 ms on IMG_9943 and 2,526.8 vs 2,409.6 ms on IMG_9955, underscoring host-load variability. The local API suite passed 121 tests and the offline vision suite passed 13 tests.

## Positive-placement motion follow-up

This offline run used 17 previously unscored timestamps from two recordings already used elsewhere in the benchmark. These are held-out frame windows from the same physical board, with no clip-level holdout available locally. Neither previously scored still was included. Before running either registration path, the reviewer drew approximate LED-body boxes from the native frames with no registration overlay. The clear LED remained visibly at the D7 footprint beside the mounting hole and RTC header as the view moved. The labels cover visible placement and exclude polarity and electrical function.

| Recording and time window | Frames | Adaptive fresh / reused / full-frame fallback | Fresh-only crops | Reused crops containing the entire labeled LED |
| --- | ---: | ---: | ---: | ---: |
| IMG_9950, 2.553333–4.123333 s | 9 | 3 / 4 / 2 | 7 | 4 / 4 |
| IMG_9956, 9.363333–10.715 s | 8 | 0 / 0 / 8 | 0 | No eligible seed |

In IMG_9950 the labeled LED center moved up to 110 native pixels from the first sample. During the four consecutive reuses the crop shifted up to 26 px left and 55 px up relative to the seed. All seven adaptive crops and all seven fresh-only crops covered 100% of the approximate LED-body boxes. Projected footprint centers on reused frames were about 29–34 px from the LED-body centers. The first fixed padded crop also covered all nine labels in this window, so this run shows that reuse followed the component and preserved coverage, with no measured coverage gain from moving the crop in this sequence. Local processing on the four reused frames was a median of about 48 ms versus 3.52 s for paired fresh-only registration. Timings are from one host and exclude decoding and inference.

IMG_9956 provided too little distributed board support for fresh registration in every sampled frame. The selector chose full-frame fallback throughout. That window measures availability under tight framing and supplies no evidence about tracking after a valid seed. No Gemini inference or verification was run, so all eight verification requests remain reserved. The seven focused local tests passed. Frozen labels, native-frame hashes, and per-frame coverage and timing are stored in the ignored `.turbo/audit/hybrid-roi` folder.
