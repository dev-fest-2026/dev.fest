# Decisions • 17 December 2026

- Start from the submitted merge in a fresh worktree. Preserve the original demo, local stub repair and raw baseline logs.
- Retain heartbeat as source fallback. The architecture describes Live, but capture the actual mode and build SHA for each evaluation before attributing results.
- Keep `origin/claude/perception-signals-cbde5b` at `89b35e4` as historical evidence. Its 17 unique commits include MediaPipe, flow and replay work. Review individual files in Git before choosing what to reuse.
- Use the existing tracked root `AGENTS.md` and project docs as the coordination index. Run native role-based sessions and isolated writes. Separate hidden final data through actual storage permissions.
- Adopt a 24-hour elapsed maximum for the parallel phase. Retain the existing app stack. Keep experimental tooling conditional on a measured gap, availability and time. See [technology choices](DEVELOPMENT-PHILOSOPHY.md) and [priorities](NEXT-STEPS.md).
- Keep functional gates fixed. Derive quantitative margins from the labeled baseline. Current synthetic replay verifies harness execution only. No model selection, candidate integration or final evaluation is authorized by that result.

- Compare existing 640 px, larger full-frame and native-pixel ROI inputs in separate paired trials before adding a detector. If recognition still fails, compare YOLOE text and visual prompts while keeping tracking fixed. Delay WebXR until a repeatable drift case survives matched 2D tracking tests. See [research evidence](research/vision-bottlenecks.md) and [experiment order](evaluation/vision-comparisons.md).

- Require replay causality, explicit evidence windows, and matching cached-input fingerprints before treating E0 as a baseline. Require valid primary result structure and checked-proof identity in the integration gate. Evaluate dynamic manual prompts on the target artifact before investing in browser integration. See the [second research pass](research/second-pass-audit.md).

- Promote bounded full-frame heartbeat detail only behind the build flag. Keep hybrid ROI and reference reuse offline pending independent coverage and reliable registration in tighter views. Show the actual verification hold in the final replay. See [final prototype handoff](demo/final-prototype.md).
