import { z } from 'zod';
import { TASK_STATUSES } from './enums.js';
import { ingestionStateSchema, stepKnowledgeInputSchema, stepKnowledgeSchema, workflowIssueSchema } from './knowledge.js';
import { mediaAssetSchema } from './media.js';

const title = z.string().trim().min(1, 'Required').max(200);

export const createTaskSchema = z.object({
  title: z.string().trim().min(3, 'At least 3 characters').max(200),
  description: z.string().trim().max(2000).default(''),
});
export type CreateTaskInput = z.input<typeof createTaskSchema>;

export const updateTaskSchema = createTaskSchema.partial();
export type UpdateTaskInput = z.input<typeof updateTaskSchema>;

export const listTasksQuerySchema = z.object({
  status: z.enum(TASK_STATUSES).optional(),
});
export type ListTasksQuery = z.infer<typeof listTasksQuerySchema>;

export const createStepSchema = z.object({
  title,
  instruction: z.string().trim().min(1, 'Required').max(4000),
  expectedResult: z.string().trim().max(2000).nullish(),
  ...stepKnowledgeInputSchema.partial().shape,
});
export type CreateStepInput = z.input<typeof createStepSchema>;

export const updateStepSchema = createStepSchema.partial();
export type UpdateStepInput = z.input<typeof updateStepSchema>;

export const reorderStepsSchema = z.object({
  stepIds: z.array(z.uuid()).min(1),
});
export type ReorderStepsInput = z.infer<typeof reorderStepsSchema>;

export const attachMediaSchema = z.object({
  mediaId: z.uuid(),
});
export type AttachMediaInput = z.infer<typeof attachMediaSchema>;

export const taskStepSchema = z.object({
  id: z.uuid(),
  position: z.number().int(),
  title: z.string(),
  instruction: z.string(),
  expectedResult: z.string().nullable(),
  ...stepKnowledgeSchema.shape,
  media: z.array(mediaAssetSchema),
});
export type TaskStep = z.infer<typeof taskStepSchema>;

export const taskSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  status: z.enum(TASK_STATUSES),
  stepCount: z.number().int(),
  publishedAt: z.iso.datetime().nullable(),
  updatedAt: z.iso.datetime(),
});
export type TaskSummary = z.infer<typeof taskSummarySchema>;

export const taskDetailSchema = taskSummarySchema.extend({
  steps: z.array(taskStepSchema),
  /** Staff only (null for interns): the last manual → workflow generation. */
  ingestion: ingestionStateSchema.nullable(),
  /** Staff only (empty for interns): what to fix (blocking) or review (warning) before publishing. */
  issues: z.array(workflowIssueSchema),
});
export type TaskDetail = z.infer<typeof taskDetailSchema>;

/**
 * Publishing needs the author's explicit review: AI-drafted steps are never published
 * unreviewed (workflow generation guide W6).
 */
export const publishTaskSchema = z.object({
  reviewConfirmed: z.literal(true, { message: 'Confirm that you checked every step against the manual' }),
});
export type PublishTaskInput = z.infer<typeof publishTaskSchema>;

/** Body of a 422 when a task can't be published yet. */
export const publishProblemsSchema = z.object({
  statusCode: z.literal(422),
  message: z.string(),
  problems: z.array(z.string()),
});
export type PublishProblems = z.infer<typeof publishProblemsSchema>;
