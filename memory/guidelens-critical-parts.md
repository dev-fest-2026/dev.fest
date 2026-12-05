---
name: guidelens-critical-parts
description: "GuideLens AI crucial parts — 3 pillars, workflow schema, structured verification engine, proactive heartbeat loop + function calls, metrics, risks"
metadata:
  node_type: memory
  type: project
  originSessionId: 6f3bb9c0-6c1d-4f9b-9004-46114c2f3048
  modified: 2026-12-05T14:32:03.230Z
---

**Three pillars:** Knowledge Ingestion (know what to do) → Proactive Guidance (guide while doing) → Structured Execution Verification (check what was done). Verification is THE most important engineering component (gives measurable completion). **Why:** this is the judged innovation and everything depends on it. **How to apply:** build/test these before UI polish; push back on scope that dilutes them.

1. **Universal Task Workflow Schema (FIRST deliverable).** Zod in packages/shared. Step: id, instruction, requiredObjects, requiredTools, expectedAction, expectedResult, verificationCriteria[{id, type, condition, mandatory}], manualChecks, commonMistakes/possibleErrors, referenceTimestamp/page, referenceImages, dependsOn. Check `type` ∈ object | quantity | position | orientation | sequence | outcome. Criteria are generated at ingestion, expert-reviewed, stored in Firestore with the approved workflow. Finalise before FE/BE split; FE uses mocks meanwhile.

2. **Structured Verification Engine.** Input to Gemini: current frame + reference images + current step + criteria. Never ask "does this look correct?" — evaluate EACH criterion independently. Output (Zod-validated): stepId, checks[{id, result PASS|FAIL|UNCERTAIN, evidence}], correctiveInstruction, overallStatus, manualConfirmationRequired. Deterministic backend rule engine decides progression: advance only if all mandatory checks PASS + manual checks confirmed; FAIL → corrective guidance; UNCERTAIN → request better evidence/angle. Gemini/Live never self-approves. Sequence checks need history from Firestore (not one image). MVP scope: object, quantity, position, orientation, visible outcome on the 2 demo tasks; NOT internal defects/mechanical safety/arbitrary tasks. No custom CV model.

3. **Proactive guidance loop (MANDATORY MVP).** Proactive instructor, minimise phone interaction. Heartbeat controller (TypeScript): capture latest frame → load current step → trigger analysis → evaluate → choose action → wait for completion → repeat; target every 2–3s, latency-bound. Pattern from Google's robotics-streaming heartbeat docs (ai.google.dev/gemini-api/docs/robotics-streaming) — that used a Robotics model; must test on our Live model. Each analysis is grounded with the step's instruction, expectedObjects, checks, possibleErrors. Gemini function calls (backend validates each before changing state): highlight_object, provide_instruction, report_error, request_new_angle, submit_verification, advance_step, continue_monitoring. "Continuous observation ≠ continuous talking" — silent when progressing fine; offer help when stuck. Guards: no overlapping requests, no repeated instructions, no stale overlays, no wrong approvals. MVP = periodic analysis + milestone verification, not continuous motion/object tracking (high difficulty).

   **Chosen architecture: DUAL AI PIPELINE** (recommended, untested): heartbeat controller samples frames → **Gemini Flash** does structured observation/evaluation → backend verification & decision engine validates vs criteria → **Gemini Live** only speaks (+ Canvas overlays, Firestore progress). Separates "AI that judges" from "AI that talks"; gives control over when to speak. Open risk: can Live reliably speak externally-triggered instructions without breaking ongoing interaction — test early. Heartbeat is an application-level reasoning trigger, NOT a WebSocket keep-alive. Start interval 3s, tune.
   Heartbeat payload: {event:"HEARTBEAT", sessionId, currentStep, instruction, expectedState, verificationCriteria, previousStatus} + frame. Decision enum: CONTINUE (silent) | CORRECT (highlight + speak) | VERIFY (submit to verification engine) | REQUEST_VIEW | ASSIST | COMPLETE (only after backend approval).
   Loop: skip if paused or user speaking → capture frame → get step → analyse → verify → handleDecision → sleep. Required controls: single in-flight analysis, turn-completion detection (Google warns new heartbeat prompts mid-reasoning cancel responses), speech detection (user questions win), repetition suppression, frame-change detection, stale-response discard (old step), camera-visibility check (never approve obstructed), retry/reconnect, pause/stop. User can interrupt anytime.
   Live session flow: load approved workflow → start camera/mic/Live → scan environment (tools/parts/initial state) → auto initial instruction + highlight → monitor → evaluate → branch → repeat.
   Principle: ingestion = what should happen; heartbeat = when to look; verification = is it correct; Live = what to say.

4. **Task state FSM** in Firestore — resume after app close; Live reconnect restores context.

5. **Metrics:** False Acceptance Rate (most important) = incorrect approved / total incorrect; False Rejection Rate; error-detection accuracy; verification latency; correction success rate. Test 3 cases: correct (approve), incorrect (detect), insufficient evidence (ask). Also poor lighting, hidden parts, angles.

**Phase order:** 1 POCs in AI Studio (video→workflow JSON, correct-vs-incorrect verification, Live camera guidance) → 2 backend foundation → 3 core verification → 4 frontend/Live → 5 deploy & eval.

**Key risks:** wrong generated steps (expert review), similar parts (reference images), false approvals, overlay drift, API cost (selective frames, reuse workflows), Live disconnects, key exposure (ephemeral tokens + Secret Manager), billing (quotas; alerts don't stop spend), safety (low-risk tasks only). Sinhala/Tamil voice unverified — captions fallback. Confirm model IDs/quotas in the Google project.
