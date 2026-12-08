import { z } from 'zod';
import {
  perceptionModelSchema,
  type PerceptionModelOutput,
} from '@guidelens/shared';

/**
 * EXPERIMENT (experiment/gemini-live-perception, docs/visual-perception/EXPERIMENT-GEMINI-LIVE.md).
 * A Gemini Live session returns its observation as a `report_observation` function call whose
 * arguments are today's perceptionModelSchema, so the existing decide() is reused unchanged.
 * Measured: Live does not enforce enums (it returned "WAITING" outside the enum), so every report
 * is validated here. A report is advisory only: nothing here approves or advances a step.
 */
export const LIVE_REPORT_TOOL = 'report_observation';

/** Function declaration for the Live setup message (JSON Schema form of the existing contract). */
export function liveToolDeclaration() {
  const { $schema: _drop, ...parameters } = z.toJSONSchema(perceptionModelSchema) as Record<string, unknown>;
  return {
    name: LIVE_REPORT_TOOL,
    description:
      'Report what the camera shows now for the current step. Call it every time you are asked for a report.',
    parametersJsonSchema: parameters,
  };
}

export type ReportOutcome =
  | { ok: true; data: PerceptionModelOutput }
  | { ok: false; reason: 'TOO_OLD' | 'INVALID'; detail?: string };

/**
 * Rejects late or malformed reports; the caller passes `data` to decide(). A report for an earlier
 * step is refused before this (the API compares stepId; the browser drops answers of an old
 * heartbeat generation), so only the age is checked here.
 */
export function acceptReport(args: unknown, ageMs: number, maxAgeMs: number): ReportOutcome {
  if (ageMs > maxAgeMs) return { ok: false, reason: 'TOO_OLD' };
  const parsed = perceptionModelSchema.safeParse(args);
  if (!parsed.success)
    return { ok: false, reason: 'INVALID', detail: parsed.error.issues[0]?.message };
  return { ok: true, data: parsed.data };
}

/**
 * Schema-valid is not correct: in the replay, criterion states were wrong in 3/7 reports. These
 * cheap checks catch the self-contradicting ones; the rest is left to decide()'s confirmations
 * and to /verify. Each firing is returned as a flag so runs can count them.
 */
const NEGATION = /\b(not|no longer|isn't|aren't|cannot|can't|never)\b/i;

export function guardCriteria(report: PerceptionModelOutput): { report: PerceptionModelOutput; flags: string[] } {
  const flags: string[] = [];
  const criteria = report.criteria.map((c) => {
    // "SATISFIED: the index finger is not raised" — the evidence disagrees with the status.
    if (c.status === 'SATISFIED' && NEGATION.test(c.evidence)) {
      flags.push(`NEGATED_EVIDENCE:${c.criterionId}`);
      return { ...c, status: 'NOT_VISIBLE' as const };
    }
    // Work still going on is not a mistake: VIOLATED needs a settled, wrong state.
    if (c.status === 'VIOLATED' && report.activity === 'WORKING') {
      flags.push(`VIOLATED_WHILE_WORKING:${c.criterionId}`);
      return { ...c, status: 'NOT_YET' as const };
    }
    return c;
  });
  return { report: flags.length ? { ...report, criteria } : report, flags };
}
