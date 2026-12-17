# Integration map

- Instructor PDF ingestion, workflow generation, expert review and versioned publication feed intern attempts. Keep authentication, media checks, snapshots, HTTP contracts and stored workflow state intact.
- In `apps/web/src/components/live/`, `LiveGuide.tsx` owns camera UI. `heartbeat.ts`, `schedule.ts` and `evidence.ts` select looks. `observer.ts` and `liveSession.ts` dispatch them. Compare capture or tracking here behind an opt-in switch. Keep overlays in `guidance/{flow,anchors,rules}.ts`. Expire uncertain anchors when evidence is stale, tracking is lost or the camera changes.
- API `perception/analyse.ts` builds the parts report and invokes `judgeParts`. `perception/live/live.service.ts` shares the judge. `decide.ts` and `packages/shared/src/perception.ts` govern evidence, validation and advice. Keep Gemini central to semantic understanding and task reasoning. Reuse request budgets and keep the current observer as fallback. Live cross-checks and Flash Lite confirmation can share model failure modes.
- `verification/verification.service.ts` and the rule engine own the separate evidence check. Only `APPROVED` advances the attempt. Model detection, overlays and readiness remain advisory.

## Experimental evidence boundary

Use existing report and tracking shapes where they express the result. For offline experiments record source frame ID and presentation time, component label and stable identity within the session, source-relative location, visibility, confidence and tracking state. Record optional spatial relationships with explicit anchors and the transform back to the full frame. Treat unknown or expired results as missing evidence. Reject invalid or out-of-order results and test coordinate mapping where applicable. Add a minimal adapter if a selected comparison requires translation. This is an experiment contract with no new runtime schema or service.

Each candidate must default off, have bounded calls and compute, and yield to the existing path on failure. Check flag-off parity and fallback before integration. Verify the active mode per run. The source selects a valid query override, then `NEXT_PUBLIC_OBSERVER`, then heartbeat. The deployment's exact revision and observer mode remain unverified.
