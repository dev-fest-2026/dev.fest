import type { TaskDetail, TaskStep as TaskStepDto, TaskSummary } from '@guidelens/shared';
import { toMediaDto } from '../media/media.mapper.js';
import type { TaskStep } from './task-step.entity.js';
import type { Task } from './task.entity.js';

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
    media: [...(step.media ?? [])]
      .sort((a, b) => a.position - b.position)
      .flatMap((link) => (link.media ? [toMediaDto(link.media)] : [])),
  };
}

export function toTaskDetail(task: Task): TaskDetail {
  const steps = [...(task.steps ?? [])].sort((a, b) => a.position - b.position);
  return { ...toTaskSummary(task, steps.length), steps: steps.map(toStepDto) };
}
