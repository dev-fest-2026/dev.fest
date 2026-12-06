import type { StepKnowledge, VerificationCriterion, VerificationCriterionInput } from '@guidelens/shared';
import type { TaskStep } from './task-step.entity.js';

const CRITERION_ID = /^c(\d+)$/;

/**
 * Gives every criterion a unique `cN` id. Ids already in use stay (so verification results
 * keep pointing at the same criterion); new or clashing ones get the next free number.
 */
export function assignCriterionIds(criteria: VerificationCriterionInput[]): VerificationCriterion[] {
  const used = new Set<string>();
  let next = 1 + Math.max(0, ...criteria.map((c) => Number(CRITERION_ID.exec(c.id ?? '')?.[1] ?? 0)));
  return criteria.map((c) => {
    let id = c.id && !used.has(c.id) ? c.id : undefined;
    if (!id) id = `c${next++}`;
    used.add(id);
    return { id, type: c.type, condition: c.condition.trim(), mandatory: c.mandatory };
  });
}

/** Trims, drops empties and duplicates (case-insensitive), keeps order. */
export function cleanList(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = raw.trim();
    const key = item.toLowerCase();
    if (item && !seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

type KnowledgeInput = Partial<Omit<StepKnowledge, 'verificationCriteria'>> & {
  verificationCriteria?: VerificationCriterionInput[];
};

/** Applies the knowledge fields that are present in `input` onto a step entity. */
export function applyKnowledge(step: TaskStep, input: KnowledgeInput): void {
  if (input.requiredObjects !== undefined) step.requiredObjects = cleanList(input.requiredObjects);
  if (input.requiredTools !== undefined) step.requiredTools = cleanList(input.requiredTools);
  if (input.manualChecks !== undefined) step.manualChecks = cleanList(input.manualChecks);
  if (input.commonMistakes !== undefined) step.commonMistakes = cleanList(input.commonMistakes);
  if (input.verificationCriteria !== undefined) {
    step.verificationCriteria = assignCriterionIds(input.verificationCriteria);
  }
  if (input.referencePage !== undefined) step.referencePage = input.referencePage;
  if (input.dependsOn !== undefined) step.dependsOn = [...new Set(input.dependsOn)];
}

export function knowledgeOf(step: TaskStep): StepKnowledge {
  return {
    requiredObjects: step.requiredObjects ?? [],
    requiredTools: step.requiredTools ?? [],
    verificationCriteria: step.verificationCriteria ?? [],
    manualChecks: step.manualChecks ?? [],
    commonMistakes: step.commonMistakes ?? [],
    referencePage: step.referencePage ?? null,
    dependsOn: step.dependsOn ?? [],
  };
}
