import { randomUUID } from 'node:crypto';
import type { StepKnowledge, WorkflowDraft } from '@guidelens/shared';
import { assignCriterionIds, cleanList } from '../tasks/step-knowledge.js';

export interface NormalisedStep extends StepKnowledge {
  id: string;
  position: number;
  title: string;
  instruction: string;
  expectedResult: string | null;
}

export interface NormalisedWorkflow {
  steps: NormalisedStep[];
  summary: string;
  /** The model's unknowns plus anything the normaliser had to drop. */
  unknowns: string[];
}

const MAX_STEPS = 50;
const MAX_LIST = 20;
const MAX_CRITERIA = 15;

const clip = (text: string, max: number) => text.trim().slice(0, max);
const list = (items: string[]) => cleanList(items.map((i) => clip(i, 300))).slice(0, MAX_LIST);
/** Drops items that also appear (same text, any case) in `other`: one rule, one list. */
const withoutAny = (items: string[], other: string[]) => {
  const seen = new Set(other.map((o) => o.trim().toLowerCase()));
  return items.filter((i) => !seen.has(i.toLowerCase()));
};

/**
 * Turns the model's draft into canonical steps: the API assigns ids, criterion ids and
 * positions; texts are trimmed to the column limits; dependencies become step ids and may only
 * point at earlier steps (no cycles). Never trusts ids or numbering from the model.
 */
export function normaliseDraft(draft: WorkflowDraft): NormalisedWorkflow {
  const unknowns = list(draft.unknowns);
  const source = draft.steps.filter((s) => s.instruction.trim() || s.title.trim());
  if (source.length > MAX_STEPS) unknowns.push(`The manual has more than ${MAX_STEPS} steps; only the first ${MAX_STEPS} were kept`);

  const ids = source.slice(0, MAX_STEPS).map(() => randomUUID());
  const steps = source.slice(0, MAX_STEPS).map((s, index): NormalisedStep => {
    const position = index + 1;
    const dependsOn: string[] = [];
    for (const n of s.dependsOnSteps) {
      if (Number.isInteger(n) && n >= 1 && n < position) dependsOn.push(ids[n - 1]!);
      else unknowns.push(`Step ${position} referred to step ${n} as a prerequisite; the reference was dropped`);
    }
    // Default dependency: the previous step (docs/ARCHITECTURE.md §7.2).
    if (dependsOn.length === 0 && position > 1) dependsOn.push(ids[index - 1]!);

    const instruction = clip(s.instruction, 4000) || clip(s.title, 4000);
    return {
      id: ids[index]!,
      position,
      title: clip(s.title, 200) || clip(instruction, 200),
      instruction,
      expectedResult: clip(s.expectedResult, 2000) || null,
      requiredObjects: list(s.requiredObjects),
      requiredTools: list(s.requiredTools),
      verificationCriteria: assignCriterionIds(
        s.verificationCriteria
          .filter((c) => c.condition.trim())
          .slice(0, MAX_CRITERIA)
          .map((c) => ({ type: c.type, condition: clip(c.condition, 500), mandatory: c.mandatory })),
      ),
      manualChecks: list(s.manualChecks),
      commonMistakes: withoutAny(list(s.commonMistakes), s.manualChecks),
      referencePage: s.referencePage !== null && s.referencePage >= 1 ? s.referencePage : null,
      dependsOn: [...new Set(dependsOn)],
    };
  });

  return { steps, summary: clip(draft.summary, 2000), unknowns };
}
