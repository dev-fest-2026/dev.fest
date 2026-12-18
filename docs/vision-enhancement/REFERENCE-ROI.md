# Reference-image ROI experiment

## Reference selection and public search

The three Drive originals were decoded locally from HEIC at **3024 × 4032**. Review used the full decoded images and unscaled crops of the R7 silkscreen and D7 area. The independent evaluator chose **IMG_9003** for registration. It shows the full perimeter, all four mounting holes, connectors, and the unpopulated R7 footprint. **IMG_9001** is a usable alternate with less top-edge margin. **IMG_9002** shows useful detail, with clipped board edges that make it a weaker primary reference. The empty R7 pads provide position evidence and must never be treated as evidence that a resistor is installed.

Image and text searches used the combined silkscreen, connector positions, and the SX1278 and RTC identifiers. Direct Google Images access was unavailable. The image search results and the closest public PCB candidate did not establish an exact host-board or revision match. Butterfly v2.0 explicitly uses a different radio and a different layout. Ai-Thinker, Semtech, and Analog Devices document the Ra-02 module, the SX1278 chip, and the DS3231 RTC. These sources explain markings and possible components but cannot locate footprints on this board. No public image was used for registration. [Butterfly v2.0](https://www.thethingsnetwork.org/forum/t/butterfly-lora-node-based-on-atmega328-and-with-rtc/21846) · [Ai-Thinker Ra-02](https://docs.ai-thinker.com/en/Ra-02/index.html) · [Semtech SX1278](https://www.semtech.com/products/wireless-rf/lora-connect/sx1278) · [Analog Devices DS3231](https://www.analog.com/en/products/ds3231.html)

## Offline method

The [reference matcher](../../apps/api/scripts/reference-roi.mjs) takes a board polygon and named footprint boxes in normalized reference coordinates. It uses AKAZE features, mutual Hamming matches and a RANSAC homography at 800 px working width. It masks out the annotated R7 and D7 regions in the reference, so surrounding printed landmarks drive the registration. It requires at least 12 inliers, 45% agreement, features in three board quadrants, and median symmetric reprojection error at most 3 working pixels. It also checks target support, board orientation and projection, the homography horizon, and that the target is within the visible query. Registration supplies a crop suggestion. The observer judges actual current evidence using the full current frame and the native-pixel crop. No private reference photo or ground-truth query coordinates were sent to Gemini. [OpenCV planar feature tracking](https://docs.opencv.org/4.5.5/dc/d16/tutorial_akaze_tracking.html)

The [offline CLI](../../apps/api/scripts/propose-reference-roi.mjs) expects already oriented input images and explicit local OpenCV.js and Sharp paths. Keep the tooling and media in the private ignored evaluation folder. The application runtime has no new dependency.

```powershell
node apps/api/scripts/propose-reference-roi.mjs --reference reference.png --query query.jpg --annotations footprints.json --target R7 --opencv opencv.js --sharp <installed-sharp-path> --output proposed.jpg
```

The annotation document contains a clockwise `board` polygon with four normalized `[x,y]` vertices and a `footprints` map of names to `[ymin,xmin,ymax,xmax]` coordinates on the 0–1000 grid. Optional `decodedSha256` binds the annotation to the exact oriented image. Query ground truth is stored separately for scoring. The checked OpenCV.js 4.11 download SHA-256 was `12271aaabcf4e76f47608a2dbd331594d7665fb2de1a8a0750838f47b6358318`. HEIC originals used the separately installed libheif-js 1.19.8 local decoder. This candidate remains offline and does not affect the demo.

## Measured comparison

Same three frozen board frames, same model and two-stage current-frame evidence gate, with the accepted registered crops tested prospectively. Historical method columns use the preserved results, including any prior retries. Under the frozen score, an identity must be present and its box must match at IoU ≥0.25 to count. Placement means the visible footprint criterion, with electrical function, solder quality and polarity outside the label. Fields below are model box IoU. The reference column includes abstentions.

| Frozen frame | Full native | Prior crop | Reference crop | Reference registration and observed time |
| --- | --- | --- | --- | --- |
| IMG_9951 R7 at 18.460 s | Missed | 0.776, manual | **0.826**, visible placement satisfied | 47/58 inliers, 0.70 px median error, 100% target-body crop coverage. 1.855 s local + 5.867 s model wall time |
| IMG_9956 D7 at 10.232 s | 0.685 | **0.923**, coarse-detection ROI | Abstained | 107/134 inliers, failed board-spread gate, 1.481 s local, zero model calls |
| IMG_9950 D7 at 3.488 s | 0.705 | **0.846**, coarse-detection ROI | **0.846**, visible placement satisfied | 34/49 inliers, 0.60 px median error, 100% target-body crop coverage. 1.325 s local + 16.935 s model wall time including one connection failure and retry |

Full native recognized, localized, and satisfied the visible placement criterion for 2/3 frames. Prior crops did so for 3/3, using a manual crop to recover R7. The reference method did so for 2/3, recovering R7 without any coarse model detection and abstaining on one D7 frame. The accepted automatic crops both contained the entire frozen target box. This does not establish a general increase in accuracy. Each clip used the same board. Uploaded alternate views registered successfully, and synthetic blank and unrelated grid images caused abstention. A real wrong-board image and near-identical PCB revision remain untested. D7 protrudes above the plane, so the method uses a margin and model localization rather than treating the projected body box as exact.

Reference registration used zero provider requests. The accepted observations used five provider requests total, four stage calls and one failed transport attempt. Completed reference looks reported 4,110 tokens for R7 and 4,062 for D7, compared with 2,757 and 2,908 for their full-native looks. The reference enhanced the look with a crop and did not use an extra inference stage. The added registration work and failed transport prevent a latency win claim. Prior R7 manual placement used a retry against a saved visual result and is not an end-to-end timing control. Cumulative local usage moved from 20 to 25 out of 34, with one observation request and all eight verification requests remaining. No verification call or advancement occurred.

Keep the existing full-frame and coarse-box paths available. The offline implementation and independent review establish that the reference approach can recover the R7 example. Runtime integration needs independently recorded sessions, a real wrong-board and near-revision challenge, and target device timing. All private terminal logs, hashes, frame crops and original media remain in the ignored evaluation directory.
