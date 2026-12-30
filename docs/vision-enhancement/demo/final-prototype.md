# Final prototype and recorded demonstration

## Mission audit and freeze

The branch is `development/vision-enhancement`, based on `854e03f` with the final worktree changes. The protected `main` remains at `dcd11d8`. The [original mission](../EIGHT-HOUR-MISSION.md), [progress](../PROGRESS.md), [priorities](../NEXT-STEPS.md), and [independent validation rules](../VALIDATION-RULES.md) describe the baseline and handoff. Independent agents reviewed promotion evidence, authored the source manual, and ran the regression and build gates. The available recordings share one PCB. Several timestamps were held out, but the same clip families and board were available during development. A sealed independent recording group was unavailable.

| Area | Evidence and decision |
| --- | --- |
| Manual, scheduling, judgment and verification | Retain the existing Next.js/NestJS pipeline, causal heartbeat, fresh evidence gate and explicit verification. Separate observed readiness from persisted approval. |
| Visual memory and tracking | Retain the existing earlier-frame context, stale-overlay rules, camera quality gates and clearer-view behavior. The pan/occlusion/lookalike guards are tested on simulated frames. |
| Resolution | Integrate bounded full-frame detail as an opt-in heartbeat capture. The existing observer, normalized overlay coordinates and proof capture remain in use. |
| Detection and reference ROI | Keep as offline experiments. Same-frame coarse crops improved both frozen D7 localizations, and the reference crop recovered the frozen R7 miss. The hybrid corrected one false placement cue on two held-out negative frames. These are useful results for a sparse, same-board set. |
| Registration reuse | Keep offline. Four reused positive crops covered the LED, but the starting padded crop also covered it and the tight view had zero valid registrations. Board-specific input lives in ignored fixture data. |
| New models and AR | YOLOE/YOLO-World, trackers and ARCore were investigated in [research](../research/shortlist.md). No new model or spatial runtime was promoted this deadline. |

## Candidate and rollback

Set `NEXT_PUBLIC_API_URL=/api` and `NEXT_PUBLIC_OBSERVE_DETAIL=1` before building the web app. Detail sets the heartbeat still width ceiling to 1280 px, preserves aspect ratio and never upscales. An oversized detail JPEG is resized to the existing 640 px width from the same captured pixels and checked again against the existing payload limit. Unset the flag and rebuild for the default 640 px path. Live mode, history JPEGs, verification capture and gating have their existing code paths. No server or schema changes are required to roll back.

Production shared, API and web builds passed at the baseline. Independent validation built the detail-enabled production web candidate and passed 124 web tests and TypeScript. The unchanged API passed 121 unit tests and 37 PostgreSQL-backed end-to-end tests. The offline vision tools passed 13 tests. The end-to-end regression suite exercises primary advancement, fallback non-advancement and familiar non-Arduino fixtures with controlled provider responses. The PCB browser run below used real Gemini.

## Actual local browser replay

1. The [inspection PDF](../../../.turbo/audit/final-demo/GuideLens-PCB-Visual-Inspection.pdf) went through the existing multipart upload and workflow generation endpoints. Gemini generated two steps in 43.3 s. The instructor reviewed the generated draft and removed two manual-confirmation items that asked the intern to attest to electrical properties outside the manual. All source-derived mandatory photo criteria remained. The workflow was published to the isolated local database.
2. The intern started the task. The browser camera adapter played recorded PCB video, and the production app used its heartbeat observer and rendering path. On the wrong-site replay the recognizer identified a clear LED and the judge produced two mistake candidates and one uncertainty. The model disagreed on the alternative site across looks. The app did not emit a stable `Fix this` cue or a verified correction; the visible guidance stayed advisory. The voice feature was active and its utterance text was captured. The edit contains captions rather than independent audio verification.
3. One explicit check submitted a fresh 1080×1920 photo from the installed-LED clip. The primary Gemini request failed with a network error. Gemini fallback marked the D7 footprint obscured and rejected the photo, telling the intern to clear their fingers from the footprint. The page displayed **Rejected**, **Step 1 of 2**, **0 approved**. Browser reload confirmed all three. The procedure, thresholds and acceptance requirements were unchanged. Positive live verification, R7 progression and real PCB completion were not observed.
4. Requests logged on the isolated API were one ingestion, six observation calls and two verification-provider attempts for the single explicit check. The ledger rose from 33 to 42 of 49. Eight requests were protected through ingestion and observation. The planned verification included one failing primary attempt and fallback spent one additional request, leaving **seven** under this cap. No later request was sent.

## Presentation

The edited video uses the genuine manual-workflow screen and the intern's replay. The side panel transcribes actual app text and speech commands, with real replay frames. Cuts are labeled. The clip ends with the real rejected proof and unchanged progress. Use the run as an example of a loaded manual, task initiation, recognized evidence and a conservative photo check. Successful completion remains demonstrated by deterministic tests and earlier rehearsal evidence, not this recording.

The local rehearsal entry is `http://localhost:3004/__final/entry`. The detail build is served by Next on 3104 and the isolated API on 4004. Browser replay controls, logs and source/export artifacts are in the ignored `.turbo/audit/final-demo/` folder. Use the offline PDF and video as the portable presentation artifacts. Raw media, credentials and private logs remain outside version control.

## Clearer-frame retry and verified completion

The retry audited the available PCB recordings before requesting any new verification. IMG_9943 had loose parts and no mounted target, so it is a missing-part example. IMG_9955 showed hand obstruction and empty D7 pads with other clear LEDs, so it is suitable for a wrong-site challenge rather than positive proof. IMG_9950 showed an installed LED, but the prior moving excerpt included a finger in the criterion area and the printed D7 marking was harder to read. IMG_9956 at 10.232 s showed the clear LED, its printed D7 mark and outline, the RTC header, and the nearby mounting hole in one unobstructed frame. IMG_9951 was reviewed from 13.820 to 26.505 s across 18 extracted samples. At 20.111667 s the board showed the R7 resistor with both leads aligned at the pads, the neighboring R6 label, and the corner trimmer footprint. Earlier fingers blocked an end, and later samples showed obstruction or motion blur. Electrical properties remain out of scope.

The exact native JPEGs were hash-frozen before the retry. A dedicated local API reused the same persisted attempt and 42-of-49 cumulative ledger. Gemini 3.5 Flash-Lite was explicitly configured as the sole primary verifier because it had responded in the previous run. The fallback non-advancement rule and all generated mandatory photo checks remained unchanged. Exact original frames were uploaded via the standard media and submission API, followed by the normal verify endpoint. This eliminated camera sampling ambiguity. The browser independently displayed each resulting persisted state.

| Frozen frame | Primary result | Persisted state |
| --- | --- | --- |
| IMG_9956 at 10.232 s | All 3 checks passed, 1.794 s model time | Step 2, 1 approved |
| IMG_9951 at 20.111667 s | All 4 checks passed, 9.383 s model time | Completed, 2 approved, no current step |

No fallback and no observation requests were used in the clearer-frame retry. The successful checks used requests 43 and 44 of 49, leaving five. Reloading showed **Task complete** and **2 approved**. Raw outputs, frame hashes and excerpts are in the ignored `.turbo/audit/final-demo` folder.

The [updated recorded demo](../../../.turbo/audit/final-demo/GuideLens-PCB-final-demo.webm) preserves the original rejection and shows both the subsequent Step 2 state and final completion. These are separate edited excerpts. The recording supports contextual spoken instructions as transcribed on screen, recognition of a clear LED, and corrective guidance from the rejected photo. It does not establish a consistent proactive `Fix this` cue, a correctly tracked arrow in the PCB footage, or independent audio quality. Wrong-site observations disagreed on the adjacent site and the tracker did not establish an eligible guide. The editor retained those outcomes as recorded.

No perception or verification code changed for the retry. The bounded, opt-in heartbeat detail capture remains the only promoted vision change. The reference and hybrid results remain too sparse for a runtime change immediately before the demo. The tighter positive D7 view did not support registration on the earlier replay, even though the same view could provide good photo proof. Recorded completion uses one board and two reviewed stills. It does not validate continuous motion, new board revisions, or generalization to other manuals.
