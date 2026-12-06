import { z } from 'zod';
import { CRITERION_TYPES, INGESTION_STATUSES, ISSUE_SEVERITIES } from './enums.js';

/**
 * Knowledge contract (docs/ARCHITECTURE.md §7.2): what a step must contain so it can be
 * guided and verified. Used by the step editor, the API and — through `workflowDraftSchema` —
 * as Gemini's structured-output schema, so the model output and the API cannot drift.
 */

const shortText = z.string().trim().min(1).max(300);
const textList = z.array(shortText).max(20);

/** One observable, testable statement about the step's result, checkable from one photo. */
export const verificationCriterionSchema = z.object({
  /** Stable within its step (c1, c2…). Assigned by the API, never by the model. */
  id: z.string().regex(/^c\d+$/),
  type: z.enum(CRITERION_TYPES),
  condition: z.string().trim().min(1, 'Required').max(500),
  mandatory: z.boolean(),
});
export type VerificationCriterion = z.infer<typeof verificationCriterionSchema>;

/** The knowledge fields of a step, beyond its title, instruction and expected result. */
export const stepKnowledgeSchema = z.object({
  requiredObjects: textList,
  requiredTools: textList,
  verificationCriteria: z.array(verificationCriterionSchema).max(15),
  /** Not camera-verifiable: the user confirms these (e.g. "screw is tight"). */
  manualChecks: textList,
  /** Drives proactive correction. */
  commonMistakes: textList,
  /** 1-based page of the source manual this step comes from. */
  referencePage: z.number().int().min(1).nullable(),
  /** Ids of steps of the same task that must be done first. */
  dependsOn: z.array(z.uuid()).max(50),
});
export type StepKnowledge = z.infer<typeof stepKnowledgeSchema>;

/** Editor input: a new criterion has no id yet; the API keeps existing ids and numbers new ones. */
export const verificationCriterionInputSchema = verificationCriterionSchema.extend({
  id: verificationCriterionSchema.shape.id.optional(),
});
export type VerificationCriterionInput = z.infer<typeof verificationCriterionInputSchema>;

export const stepKnowledgeInputSchema = stepKnowledgeSchema.extend({
  verificationCriteria: z.array(verificationCriterionInputSchema).max(15),
});

export const EMPTY_STEP_KNOWLEDGE: StepKnowledge = {
  requiredObjects: [],
  requiredTools: [],
  verificationCriteria: [],
  manualChecks: [],
  commonMistakes: [],
  referencePage: null,
  dependsOn: [],
};

// ---- Gemini output ----

/**
 * What Gemini returns for a manual. No ids: the API assigns them. Steps reference each
 * other by 1-based number. Kept inside Gemini's supported JSON-Schema subset.
 */
export const workflowDraftSchema = z.object({
  summary: z.string().describe('One or two sentences: what the procedure produces.'),
  parts: z
    .array(z.object({ name: z.string(), quantity: z.number().int().nullable() }))
    .describe('Inventory of parts and fasteners the manual lists, if any.'),
  steps: z
    .array(
      z.object({
        title: z.string().describe('Short imperative title, max 8 words.'),
        instruction: z.string().describe('What the person does, in plain words.'),
        expectedResult: z.string().describe('What the result looks like when the step is done correctly.'),
        requiredObjects: z.array(z.string()).describe('Parts visible in this step.'),
        requiredTools: z.array(z.string()),
        verificationCriteria: z
          .array(
            z.object({
              type: z.enum(CRITERION_TYPES),
              condition: z
                .string()
                .describe('One statement that can be confirmed or refuted from a single photo of the result.'),
              mandatory: z.boolean(),
            }),
          )
          .describe('Visually observable completion conditions. Anything not visible goes to manualChecks.'),
        manualChecks: z.array(z.string()).describe('Conditions the camera cannot confirm; the person confirms them.'),
        commonMistakes: z.array(z.string()).describe('Mistakes the manual warns about or that are likely here.'),
        referencePage: z.number().int().nullable().describe('1-based PDF page this step comes from, or null.'),
        dependsOnSteps: z
          .array(z.number().int())
          .describe('1-based numbers of earlier steps that must be finished first. Empty = only the previous step.'),
      }),
    )
    .describe('Chronological steps. One step = one achievable action with an observable outcome.'),
  unknowns: z
    .array(z.string())
    .describe('Details the manual leaves unclear or missing (quantities, orientation, model applicability).'),
});
export type WorkflowDraft = z.infer<typeof workflowDraftSchema>;

// ---- ingestion state and validation issues ----

export const workflowIssueSchema = z.object({
  severity: z.enum(ISSUE_SEVERITIES),
  /** null = about the whole task. */
  stepPosition: z.number().int().nullable(),
  message: z.string(),
});
export type WorkflowIssue = z.infer<typeof workflowIssueSchema>;

/** Persisted on the task. Shown to staff only. */
export const ingestionStateSchema = z.object({
  status: z.enum(INGESTION_STATUSES),
  sourceMediaId: z.uuid(),
  sourceFilename: z.string().nullable(),
  /** Generation attempts for this task so far. */
  attempts: z.number().int(),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
  /** Why the last attempt failed, in words for the author. */
  error: z.string().nullable(),
  /** Whether trying again may help (model/network trouble, not a bad file). */
  retryable: z.boolean(),
  /** Model's "unclear or missing" notes from the last successful generation. */
  unknowns: z.array(z.string()),
  /** Provenance of the last successful generation. */
  model: z.string().nullable(),
  /**
   * The primary model was busy and a lighter fallback drafted the steps. Fallback drafts miss
   * much more diagram information (benchmark 2026-12-06): an expert must check them against the manual.
   */
  usedFallback: z.boolean().default(false),
  promptVersion: z.string().nullable(),
});
export type IngestionState = z.infer<typeof ingestionStateSchema>;

export const generateWorkflowSchema = z.object({
  /** An uploaded PDF that passed the checks. */
  mediaId: z.uuid(),
  /** The task already has steps: replace them. Without this a 409 protects the author's work. */
  replaceSteps: z.boolean().default(false),
});
export type GenerateWorkflowInput = z.input<typeof generateWorkflowSchema>;
