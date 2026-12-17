# Research and shortlist • 17 December 2026

## Practices adopted

- Discover project rules through root `AGENTS.md` and check them in a fresh session after edits. Use parallel read-only research and test review with clear write owners. Codex subagents inherit permissions. Keep evaluator-only media in storage or an account that denies builders access. [Codex instructions](https://learn.chatgpt.com/docs/agent-configuration/agents-md) · [Codex subagents](https://learn.chatgpt.com/docs/agent-configuration/subagents) · [Git worktrees](https://git-scm.com/docs/git-worktree)
- Establish simple controls, representative cases and paired comparisons. Keep repeats grouped by recording session and publish limitations. [Google Rules of ML](https://developers.google.com/machine-learning/guides/rules-of-ml) · [OpenAI evaluation guide](https://developers.openai.com/api/docs/guides/evaluation-best-practices) · [GroupShuffleSplit](https://scikit-learn.org/stable/modules/generated/sklearn.model_selection.GroupShuffleSplit.html)
- Reuse the scheduler harness first. Chromium exposes Y4M fake webcam input and Playwright supports passing launch arguments. Keep browser replay tooling isolated. Verify timing with actual frame metadata. [Chromium switches](https://chromium.googlesource.com/chromium/src/media/+/6760dea8c2d6c53ccff225b0717d02d80752d252/base/media_switches.cc) · [Playwright launch](https://playwright.dev/docs/api/class-browsertype#browser-type-launch) · [ffprobe](https://ffmpeg.org/ffprobe.html)

## Candidates gated on baseline errors

| Problem | First comparison | Later options |
| --- | --- | --- |
| Small parts missed | Same Gemini model, current-size full frame versus native-resolution full frame. Then test a high-resolution region with context as a separate factor | SAHI or a detector only when the simple comparisons leave a measured gap |
| Similar components confused | Same model with and without one reference image from development data | YOLOE visual prompts or other open-vocabulary detectors if reference prompting alone falls short |
| Overlay drift or identity loss | Existing anchor and flow tracker on motion and occlusion cases, then one constrained correction | BoT-SORT, TAPIR or CoTracker when a measured tracking gap justifies a benchmark |

SAHI's primary paper evaluates slicing on aerial benchmarks. GuideLens must measure recall, false detections and latency on its own footage. Ultralytics documents visual prompting and tracker motion compensation. Review the terms for the exact implementation and weights before downloads or integration. Published capability does not establish suitability on this laptop or target browser. [SAHI paper](https://arxiv.org/abs/2202.06934) · [YOLOE](https://docs.ultralytics.com/models/yoloe) · [BoT-SORT integration](https://docs.ultralytics.com/modes/track) · [Ultralytics licensing](https://www.ultralytics.com/license)

These are research leads. See [earlier experiments](history.md) before opening a candidate case.

For the later literature review and the live rehearsal failure analysis, see [vision bottlenecks and research](vision-bottlenecks.md) and the [first-lab protocol](../evaluation/vision-comparisons.md).
