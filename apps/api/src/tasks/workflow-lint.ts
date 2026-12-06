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

    if (!step.expectedResult?.trim()) warning(n, `Step ${n} has no expected result`);
    if (ctx.sourcePageCount !== null) {
      if (step.referencePage === null) warning(n, `Step ${n} has no manual page reference`);
      else if (step.referencePage > ctx.sourcePageCount) {
        warning(n, `Step ${n} cites page ${step.referencePage}, but the manual has ${ctx.sourcePageCount} pages`);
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

export const blockingMessages = (issues: WorkflowIssue[]) =>
  issues.filter((i) => i.severity === 'blocking').map((i) => i.message);
