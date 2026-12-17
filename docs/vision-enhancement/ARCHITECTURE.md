# Integration map

- Instructor PDF ingestion → expert review → published version → intern attempt. Preserve authentication, media checks, snapshots and existing HTTP contracts.
- apps/web/src/components/live/LiveGuide.tsx coordinates camera UI. heartbeat.ts, schedule.ts and evidence.ts select looks. observer.ts and liveSession.ts dispatch them. Compare capture or tracking behind an opt-in switch here. Keep overlays in guidance/{flow,anchors,rules}.ts. Expire uncertain anchors on movement or lost evidence.
- apps/api/src/perception/analyse.ts produces a parts report then calls judgeParts. live/live.service.ts shares the judge. decide.ts and packages/shared/src/perception.ts govern memory, validation and advice. Reuse these contracts and existing budget controls. Flash Lite confirmation and Live cross-checks can share failure modes.
- verification/verification.service.ts and the rule engine own the independent photo verdict. Only APPROVED may advance the attempt. Advice never grants approval.

No architecture changes approved. Each experiment defaults off, has its own switch and bounded cost, and yields to the existing path on failure. Test stale results, cancellation and switch-off before integration.
