import type { Attempt as AttemptDto, Submission as SubmissionDto, TaskStep as TaskStepDto } from '@guidelens/shared';
import { toMediaDto } from '../media/media.mapper.js';
import type { Attempt } from './attempt.entity.js';
import type { StepSubmission } from './step-submission.entity.js';

export function toSubmissionDto(s: StepSubmission): SubmissionDto {
  return {
    id: s.id,
    stepId: s.stepId,
    status: s.status,
    media: toMediaDto(s.media!),
    reviewerNote: s.reviewerNote,
    reviewedAt: s.reviewedAt?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
  };
}

/**
 * `taskVersion` and `submissions` (with their media) must be loaded; `steps` are the pinned
 * version's steps. Only the latest submission per step is returned.
 */
export function toAttemptDto(attempt: Attempt, steps: TaskStepDto[]): AttemptDto {
  const latest = new Map<string, StepSubmission>();
  for (const s of [...(attempt.submissions ?? [])].sort((a, b) => +a.createdAt - +b.createdAt)) {
    latest.set(s.stepId, s);
  }
  return {
    id: attempt.id,
    taskId: attempt.taskId,
    taskTitle: attempt.taskVersion!.title,
    taskVersion: attempt.taskVersion!.version,
    steps,
    status: attempt.status,
    currentStepId: attempt.currentStepId,
    startedAt: attempt.startedAt.toISOString(),
    completedAt: attempt.completedAt?.toISOString() ?? null,
    submissions: [...latest.values()].map(toSubmissionDto),
  };
}
