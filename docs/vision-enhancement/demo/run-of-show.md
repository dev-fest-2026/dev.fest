# Ten-minute presentation

| Time | Present | Suggested words or action |
| --- | --- | --- |
| 0:00–1:00 | Problem | “A trainee can read a manual and still miss the one physical detail that decides whether a step is correct. The supervisor often finds out after the work moves on. GuideLens puts guidance and an explicit check at the workbench.” |
| 1:00–2:00 | Product | Show the role handoff. “An instructor reviews a draft workflow against the manual. A trainee works one step at a time. Each step has a visible criterion and can also require a manual confirmation.” Have a reviewed workflow already published. |
| 2:00–5:00 | Demo | Start the rehearsed task as the intern. Show the step and its criterion. Pause long enough for a rehearsed cue. Show one clear incomplete state with the step held, then supply the correct evidence and show explicit approval and advancement. Call out the check and persisted step number so the audience can follow. |
| 5:00–7:30 | Engineering | “The heartbeat chooses when to look and can attach earlier frames. The perception model reports visible parts before a text judge reasons about the task. The interface can guide from that result. A separate check evaluates a photo against the published criteria, and the rule engine controls advancement.” Show the observer mode actually running. |
| 7:30–8:30 | Evidence | “On one recorded hand clip, our simulated scheduler reduced median action-end-to-next-look delay from 6.9 to 1.5 seconds. It reduced looks during action from five to one on that clip. Those are scheduler measures with fixed mock answer time.” If there's time, mention why MediaPipe and optical-flow scheduling stayed experiments. |
| 8:30–9:30 | Business | “The use case is repeatable supervised training. Our first pilot would measure time to complete, instructor interventions, rework, and false approvals. The team would retain oversight where the camera cannot verify the work.” |
| 9:30–10:00 | Close | “GuideLens turns a reviewed manual into a guided task and makes the evidence check explicit. Our next benchmark measures how often it holds or approves correctly on real tasks.” |

## Live demonstration cues

- Rehearse on a safe tabletop task with large, distinct parts. The documented finger task is a physical fallback when assembly has insufficient evidence. Use the wheel task for a workflow walkthrough only, without lifting a real vehicle on stage. Avoid making a safety or general assembly claim from either demo.
- Start with the exact pinned browser, task and observer configuration that passed rehearsal. Have an intern attempt ready and keep credentials off the shared screen. Choose one high-contrast action and put the camera on a stand.
- For the incomplete state, show the hold or rejection only if it was verified in rehearsal. Narrate that “Looks done” is advisory whenever it appears. On the enhancement branch, a visibility warning asks for a clearer view and a fallback-only pass asks for a retry while holding the step. Show arrows or voice when they are timely, with a pre-recorded example available if the live cue is absent.
- If the camera, network or model stalls for roughly 15 seconds, switch to a labeled offline recording of a rehearsed run. Narrate the held step and advance from that clip. If no approved recording exists, switch to the workflow and architecture walkthrough. End the demo segment by 5:00.
- Rehearsal, backup recording and independent accuracy results are open items. See [release gates and test cards](readiness.md).
