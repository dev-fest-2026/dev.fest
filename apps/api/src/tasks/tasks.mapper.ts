import type { MediaAsset as MediaAssetDto, TaskDetail, TaskStep as TaskStepDto, TaskSummary } from '@guidelens/shared';
import type { MediaAsset } from '../media/media-asset.entity.js';
import { toMediaDto } from '../media/media.mapper.js';
import { knowledgeOf } from './step-knowledge.js';
import type { TaskStep } from './task-step.entity.js';
import type { SnapshotStep } from './task-version.entity.js';
import type { Task } from './task.entity.js';
import { lintWorkflow } from './workflow-lint.js';

export function toTaskSummary(task: Task, stepCount: number): TaskSummary {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    stepCount,
    publishedAt: task.publishedAt?.toISOString() ?? null,
    updatedAt: task.updatedAt.toISOString(),
  };
}

export function toStepDto(step: TaskStep): TaskStepDto {
  return {
    id: step.id,
    position: step.position,
    title: step.title,
    instruction: step.instruction,
    expectedResult: step.expectedResult,
    ...knowledgeOf(step),
    media: [...(step.media ?? [])]
      .sort((a, b) => a.position - b.position)
      .flatMap((link) => (link.media ? [toMediaDto(link.media)] : [])),
  };
}

/** A step frozen for a TaskVersion: its media by id, in order. */
export function toSnapshotStep(step: TaskStep): SnapshotStep {
  const { media, ...rest } = toStepDto(step);
  return { ...rest, mediaIds: media.map((m) => m.id) };
}

/** Snapshot steps back to DTOs. A media id missing from `media` is left out. */
export function fromSnapshot(steps: SnapshotStep[], media: Map<string, MediaAsset>): TaskStepDto[] {
  return steps.map(({ mediaIds, ...rest }) => ({
    ...rest,
    media: mediaIds.flatMap((id): MediaAssetDto[] => {
      const asset = media.get(id);
      return asset ? [toMediaDto(asset)] : [];
    }),
  }));
}

/** Validation issues of a task's current steps (also what blocks publishing). */
export function taskIssues(task: Task) {
  const steps = (task.steps ?? []).map((s) => ({ ...s, ...knowledgeOf(s) }));
  const ready = task.ingestion?.status === 'ready' ? task.ingestion : null;
  return lintWorkflow(steps, {
    sourcePageCount: task.sourceMedia?.pageCount ?? null,
    unknowns: ready?.unknowns ?? [],
    fallbackModel: ready?.usedFallback ? ready.model : null,
  });
}

/** `staff` adds the authoring view: ingestion status and validation issues. */
export function toTaskDetail(task: Task, staff: boolean): TaskDetail {
  const steps = [...(task.steps ?? [])].sort((a, b) => a.position - b.position);
  return {
    ...toTaskSummary(task, steps.length),
    steps: steps.map(toStepDto),
    // Records saved before `usedFallback` existed lack it.
    ingestion: staff && task.ingestion ? { ...task.ingestion, usedFallback: task.ingestion.usedFallback ?? false } : null,
    issues: staff ? taskIssues(task) : [],
  };
}
