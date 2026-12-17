import type {
  CheckVerdict,
  VerificationCriterion,
  VerificationModelOutput,
  VerifyOutcome,
} from '@guidelens/shared';

/** A PASS below this is treated as not shown clearly enough (biased toward false rejection, §7.6). */
export const DEFAULT_MIN_CONFIDENCE = 0.6;

export interface Judgement {
  outcome: VerifyOutcome;
  checks: CheckVerdict[];
  message: string;
}

/**
 * Deterministic rule engine (docs/ARCHITECTURE.md §7.6) over the model's per-criterion verdicts.
 * Manual confirmations are handled before the photo is checked. Unknown criterion ids are
 * ignored; a criterion without an answer is UNCERTAIN, so nothing missing can become a PASS.
 */
export function judge(
  criteria: VerificationCriterion[],
  output: VerificationModelOutput,
  { minConfidence = DEFAULT_MIN_CONFIDENCE, fallback = false } = {},
): Judgement {
  const answers = new Map<string, CheckVerdict>();
  const duplicates = new Set<string>();
  const validThreshold = Number.isFinite(minConfidence) && minConfidence >= 0 && minConfidence <= 1;
  for (const check of output.checks) {
    if (answers.has(check.criterionId)) {
      duplicates.add(check.criterionId);
    } else {
      answers.set(check.criterionId, {
        ...check,
        confidence: Math.min(1, Math.max(0, check.confidence)),
      });
    }
  }
  const checks = criteria.map(
    (c): CheckVerdict =>
      (duplicates.has(c.id) ? undefined : answers.get(c.id)) ?? {
        criterionId: c.id,
        result: 'UNCERTAIN',
        evidence: 'No answer for this criterion',
        confidence: 0,
      },
  );
  const verdict = new Map(checks.map((c) => [c.criterionId, c]));
  const mandatory = criteria.filter((c) => c.mandatory);
  const list = (items: VerificationCriterion[]) =>
    items.map((c) => c.condition).join('; ');

  if (mandatory.length === 0) {
    return {
      outcome: 'INSUFFICIENT_EVIDENCE',
      checks,
      message:
        'This step has no camera checks. Ask your instructor to check it.',
    };
  }
  const failed = mandatory.filter((c) => verdict.get(c.id)!.result === 'FAIL');
  if (failed.length > 0) {
    const fix = output.correctiveInstruction?.trim();
    return {
      outcome: 'REJECTED',
      checks,
      message: fix || `Not right yet: ${list(failed)}.`,
    };
  }
  const unclear = mandatory.filter((c) => {
    const v = verdict.get(c.id)!;
    return v.result === 'UNCERTAIN' || !v.evidence.trim() || !validThreshold || v.confidence < minConfidence;
  });
  if (unclear.length > 0) {
    return {
      outcome: 'INSUFFICIENT_EVIDENCE',
      checks,
      message: `Take a clearer photo that shows: ${list(unclear)}.`,
    };
  }
  if (fallback) {
    return {
      outcome: 'INSUFFICIENT_EVIDENCE',
      checks,
      message: 'The primary AI check is unavailable. Try again to verify this step.',
    };
  }
  return { outcome: 'APPROVED', checks, message: 'Step approved.' };
}
