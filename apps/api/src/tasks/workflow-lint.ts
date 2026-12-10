import type { StepKnowledge, WorkflowIssue } from '@guidelens/shared';

export interface LintStep extends StepKnowledge {
  id: string;
  position: number;
  instruction: string;
  expectedResult: string | null;
}

export interface LintContext {
  /** Page count of the source manual, when the task has one. */
  sourcePageCount: number | null;
  /** The model's "unclear or missing" notes from the last generation. */
  unknowns?: string[];
  /** Set when a fallback model drafted the steps: the model's name. */
  fallbackModel?: string | null;
}

/**
 * Validates a workflow before it can guide anyone. Pure, so it is unit-tested without a database.
 * blocking → publishing is refused; warning → the author should review it.
 */
export function lintWorkflow(steps: LintStep[], ctx: LintContext): WorkflowIssue[] {
  const issues: WorkflowIssue[] = [];
  const blocking = (stepPosition: number | null, message: string) =>
    issues.push({ severity: 'blocking', stepPosition, message });
  const warning = (stepPosition: number | null, message: string) =>
    issues.push({ severity: 'warning', stepPosition, message });

  const ordered = [...steps].sort((a, b) => a.position - b.position);
  if (ordered.length === 0) blocking(null, 'Add at least one step');
  const positionOf = new Map(ordered.map((s) => [s.id, s.position]));

  for (const step of ordered) {
    const n = step.position;
    if (!step.instruction.trim()) blocking(n, `Step ${n} has no instruction`);
    if (!step.verificationCriteria.some((c) => c.mandatory)) {
      blocking(n, `Step ${n} needs at least one mandatory verification criterion`);
    }
    const ids = step.verificationCriteria.map((c) => c.id);
    if (new Set(ids).size !== ids.length) blocking(n, `Step ${n} has duplicate criterion ids`);

    for (const dep of step.dependsOn) {
      const depPosition = positionOf.get(dep);
      if (depPosition === undefined) blocking(n, `Step ${n} depends on a step that no longer exists`);
      // Only earlier steps: this also rules out dependency cycles.
      else if (depPosition >= n) blocking(n, `Step ${n} can only depend on earlier steps (not step ${depPosition})`);
    }

    for (const [check, mistake] of sameRulePairs(step.manualChecks, step.commonMistakes)) {
      warning(n, `Step ${n}: the manual check "${check}" and the common mistake "${mistake}" look like the same rule. Keep it in one list.`);
    }

    if (!step.expectedResult?.trim()) warning(n, `Step ${n} has no expected result`);
    if (ctx.sourcePageCount !== null) {
      if (step.referencePage === null) warning(n, `Step ${n} has no manual page reference`);
      else if (step.referencePage > ctx.sourcePageCount) {
        // A page that doesn't exist can't be shown or used as evidence (guide test T5).
        blocking(n, `Step ${n} cites page ${step.referencePage}, but the manual has ${ctx.sourcePageCount} pages`);
      }
    }
  }

  if (ctx.fallbackModel) {
    warning(
      null,
      `Drafted by the backup model (${ctx.fallbackModel}) because the main model was busy. It often misses details shown only in diagrams: check every step against the manual, or generate again later.`,
    );
  }
  for (const unknown of ctx.unknowns ?? []) warning(null, `Unclear in the manual: ${unknown}`);
  return issues;
}

// Words that carry no meaning of their own here, including negations: a rule and its opposite
// ("glue on all dowels" / "dowels without glue") must still match.
const FILLER = new Set(['that', 'this', 'with', 'without', 'each', 'every', 'from', 'into', 'onto', 'they', 'them',
  'their', 'there', 'when', 'before', 'after', 'ensure', 'make', 'sure', 'check', 'never', 'always', 'not',
  'dont', 'does', 'have', 'been', 'being', 'incorrectly', 'correctly', 'properly', 'should', 'must']);

function keyWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9 ]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 3 && !FILLER.has(w))
      .map((w) => w.replace(/(es|s)$/, '')),
  );
}

/**
 * Manual check / common mistake pairs that share most key words: probably one rule written
 * twice (a check and its opposite). A hint for the reviewer only, so nothing is removed.
 */
export function sameRulePairs(checks: string[], mistakes: string[]): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  for (const check of checks) {
    const a = keyWords(check);
    for (const mistake of mistakes) {
      const b = keyWords(mistake);
      const shared = [...b].filter((w) => a.has(w)).length;
      if (shared >= 2 && shared / Math.min(a.size, b.size) >= 0.6) pairs.push([check, mistake]);
    }
  }
  return pairs;
}

export const blockingMessages = (issues: WorkflowIssue[]) =>
  issues.filter((i) => i.severity === 'blocking').map((i) => i.message);
