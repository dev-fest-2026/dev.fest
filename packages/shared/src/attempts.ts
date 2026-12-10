import { z } from 'zod';
import { ATTEMPT_STATUSES, SUBMISSION_STATUSES } from './enums.js';
import { mediaAssetSchema } from './media.js';
import { taskStepSchema } from './tasks.js';

export const startAttemptSchema = z.object({
  taskId: z.uuid(),
});
export type StartAttemptInput = z.infer<typeof startAttemptSchema>;

export const listAttemptsQuerySchema = z.object({
  taskId: z.uuid().optional(),
});
export type ListAttemptsQuery = z.infer<typeof listAttemptsQuerySchema>;

/** The intern's proof for one step: a file that already passed the upload checks. */
export const submitStepSchema = z.object({
  mediaId: z.uuid(),
});
export type SubmitStepInput = z.infer<typeof submitStepSchema>;

export const submissionSchema = z.object({
  id: z.uuid(),
  stepId: z.uuid(),
  status: z.enum(SUBMISSION_STATUSES),
  media: mediaAssetSchema,
  reviewerNote: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type Submission = z.infer<typeof submissionSchema>;

export const attemptSchema = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  taskTitle: z.string(),
  /** The published version this attempt is pinned to: its steps never change mid-run. */
  taskVersion: z.number().int(),
  /** The steps of that version, in order. */
  steps: z.array(taskStepSchema),
  status: z.enum(ATTEMPT_STATUSES),
  /** The first step not approved yet; null once every step is approved (then the attempt is completed). */
  currentStepId: z.uuid().nullable(),
  startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime().nullable(),
  /** The latest submission for each step that has one. */
  submissions: z.array(submissionSchema),
});
export type Attempt = z.infer<typeof attemptSchema>;

/**
 * What the guidance and verification modules need for the step the user is on: the approved
 * step (criteria, mistakes, reference media) and the previous step's result for sequence checks.
 * Retrieved by id, never by similarity (docs/ARCHITECTURE.md §7.3).
 */
export const stepContextSchema = z.object({
  attemptId: z.uuid(),
  taskId: z.uuid(),
  taskTitle: z.string(),
  taskVersion: z.number().int(),
  stepCount: z.number().int(),
  /** null once every step has proof. */
  step: taskStepSchema.nullable(),
  previousStep: z
    .object({ id: z.uuid(), position: z.number().int(), title: z.string(), expectedResult: z.string().nullable() })
    .nullable(),
  /** The next step, so observation can tell a premature action from work on this step. */
  nextStep: z
    .object({ id: z.uuid(), position: z.number().int(), title: z.string(), instruction: z.string() })
    .nullable(),
  /**
   * The current step's manual checks with ids (m1, m2… by position). Stable because the version
   * never changes: the verifier records the person's confirmation per id.
   */
  manualChecks: z.array(z.object({ id: z.string().regex(/^m\d+$/), text: z.string() })),
  /** The current step's common mistakes with ids (x1, x2… by position), so observation can name one. */
  commonMistakes: z.array(z.object({ id: z.string().regex(/^x\d+$/), text: z.string() })),
  /**
   * The manual page the current step comes from. The API can load it as a one-page PDF
   * (MediaService.pagePdf) to show the model the real source. null without a manual or page.
   */
  sourcePage: z.object({ mediaId: z.uuid(), page: z.number().int().min(1) }).nullable(),
});
export type StepContext = z.infer<typeof stepContextSchema>;
