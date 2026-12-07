import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  CreateStepInput,
  CreateTaskInput,
  PublicUser,
  PublishProblems,
  TaskStatus,
  UpdateStepInput,
  UpdateTaskInput,
} from '@guidelens/shared';
import { EMPTY_STEP_KNOWLEDGE } from '@guidelens/shared';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { isStaff, isVisualMedia } from '../media/media.service.js';
import { StepMedia } from './step-media.entity.js';
import { applyKnowledge } from './step-knowledge.js';
import { taskIssues, toSnapshotStep } from './tasks.mapper.js';
import { blockingMessages } from './workflow-lint.js';
import { TaskStep } from './task-step.entity.js';
import { Task } from './task.entity.js';
import { TaskVersion } from './task-version.entity.js';

/**
 * Rules:
 * - Interns see published tasks only; staff see everything.
 * - Only drafts can be edited (task, steps, step media). Unpublish to edit a published task.
 * - Publishing saves an immutable TaskVersion (v1, v2, …). Attempts run on their version, so
 *   unpublishing and editing never changes a run in progress; new attempts use the latest.
 * - Publishing needs a workflow without blocking issues (see workflow-lint.ts): at least one
 *   step, and every step has an instruction and a mandatory verification criterion.
 */
@Injectable()
export class TasksService {
  constructor(
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(TaskStep) private readonly steps: Repository<TaskStep>,
    @InjectRepository(StepMedia) private readonly stepMedia: Repository<StepMedia>,
    @InjectRepository(MediaAsset) private readonly media: Repository<MediaAsset>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async list(user: PublicUser, status?: TaskStatus) {
    const qb = this.tasks.createQueryBuilder('task').orderBy('task.updatedAt', 'DESC');
    if (!isStaff(user)) qb.where("task.status = 'published'");
    else if (status) qb.where('task.status = :status', { status });
    const tasks = await qb.getMany();
    if (tasks.length === 0) return [];

    // One grouped query for every task's step count.
    const rows: Array<{ taskId: string; count: string }> = await this.steps
      .createQueryBuilder('step')
      .select('step.task_id', 'taskId')
      .addSelect('COUNT(*)', 'count')
      .where('step.task_id IN (:...ids)', { ids: tasks.map((t) => t.id) })
      .groupBy('step.task_id')
      .getRawMany();
    const counts = new Map(rows.map((r) => [r.taskId, Number(r.count)]));
    return tasks.map((task) => ({ task, stepCount: counts.get(task.id) ?? 0 }));
  }

  async get(id: string, user: PublicUser): Promise<Task> {
    const task = await this.tasks.findOne({
      where: { id },
      relations: { steps: { media: { media: true } }, sourceMedia: true },
    });
    if (!task || (!isStaff(user) && task.status !== 'published')) {
      throw new NotFoundException('Task not found');
    }
    return task;
  }

  async create(input: CreateTaskInput, user: PublicUser): Promise<Task> {
    const task = await this.tasks.save(
      this.tasks.create({
        title: input.title,
        description: input.description ?? '',
        createdById: user.id,
      }),
    );
    return this.get(task.id, user);
  }

  async update(id: string, input: UpdateTaskInput, user: PublicUser): Promise<Task> {
    const task = await this.getDraft(id, user);
    if (input.title !== undefined) task.title = input.title;
    if (input.description !== undefined) task.description = input.description;
    await this.tasks.save(task);
    return this.get(id, user);
  }

  async remove(id: string, user: PublicUser): Promise<void> {
    await this.getDraft(id, user, 'Only draft tasks can be deleted. Archive it instead.');
    await this.tasks.delete({ id });
  }

  async publish(id: string, user: PublicUser): Promise<Task> {
    const task = await this.get(id, user);
    if (task.status === 'published') return task;
    if (task.status === 'archived') {
      throw new ConflictException('Restore the task to draft before publishing it');
    }
    const problems = blockingMessages(taskIssues(task));
    if (problems.length > 0) {
      const body: PublishProblems = {
        statusCode: 422,
        message: 'The task is not ready to publish',
        problems,
      };
      throw new UnprocessableEntityException(body);
    }
    const steps = [...(task.steps ?? [])].sort((a, b) => a.position - b.position);
    const publishedAt = new Date();
    await this.dataSource.transaction(async (tx) => {
      const last = await tx.getRepository(TaskVersion).maximum('version', { taskId: id });
      await tx.insert(TaskVersion, {
        taskId: id,
        version: (last ?? 0) + 1,
        title: task.title,
        description: task.description,
        sourceMediaId: task.sourceMediaId,
        steps: steps.map(toSnapshotStep),
        publishedById: user.id,
        publishedAt,
      });
      await tx.update(Task, { id }, { status: 'published', publishedAt });
    });
    return this.get(id, user);
  }

  /** Published or archived → draft, so it can be edited again. */
  async toDraft(id: string, user: PublicUser): Promise<Task> {
    await this.get(id, user);
    await this.tasks.update({ id }, { status: 'draft', publishedAt: null });
    return this.get(id, user);
  }

  async archive(id: string, user: PublicUser): Promise<Task> {
    await this.get(id, user);
    await this.tasks.update({ id }, { status: 'archived', publishedAt: null });
    return this.get(id, user);
  }

  // ---- steps ----

  async addStep(taskId: string, input: CreateStepInput, user: PublicUser): Promise<Task> {
    await this.getDraft(taskId, user);
    const last = await this.steps.maximum('position', { taskId });
    const step = this.steps.create({
      taskId,
      position: (last ?? 0) + 1,
      title: input.title,
      instruction: input.instruction,
      expectedResult: input.expectedResult ?? null,
      ...EMPTY_STEP_KNOWLEDGE,
    });
    applyKnowledge(step, input);
    await this.steps.save(step);
    await this.touch(taskId);
    return this.get(taskId, user);
  }

  async updateStep(taskId: string, stepId: string, input: UpdateStepInput, user: PublicUser) {
    await this.getDraft(taskId, user);
    const step = await this.getStep(taskId, stepId);
    if (input.title !== undefined) step.title = input.title;
    if (input.instruction !== undefined) step.instruction = input.instruction;
    if (input.expectedResult !== undefined) step.expectedResult = input.expectedResult ?? null;
    applyKnowledge(step, input);
    await this.steps.save(step);
    await this.touch(taskId);
    return this.get(taskId, user);
  }

  async removeStep(taskId: string, stepId: string, user: PublicUser) {
    await this.getDraft(taskId, user);
    await this.getStep(taskId, stepId);
    await this.dataSource.transaction(async (tx) => {
      await tx.delete(TaskStep, { id: stepId });
      const repo = tx.getRepository(TaskStep);
      for (const other of await repo.find({ where: { taskId } })) {
        if (other.dependsOn.includes(stepId)) {
          await repo.update({ id: other.id }, { dependsOn: other.dependsOn.filter((d) => d !== stepId) });
        }
      }
      await this.renumber(repo, taskId);
    });
    await this.touch(taskId);
    return this.get(taskId, user);
  }

  /** `stepIds` must list every step of the task exactly once, in the new order. */
  async reorderSteps(taskId: string, stepIds: string[], user: PublicUser) {
    await this.getDraft(taskId, user);
    const current = await this.steps.find({ where: { taskId }, select: { id: true } });
    const same =
      stepIds.length === current.length &&
      new Set(stepIds).size === stepIds.length &&
      current.every((s) => stepIds.includes(s.id));
    if (!same) throw new BadRequestException('stepIds must list every step of the task once');

    await this.dataSource.transaction(async (tx) => {
      for (const [index, id] of stepIds.entries()) {
        await tx.update(TaskStep, { id }, { position: index + 1 });
      }
    });
    await this.touch(taskId);
    return this.get(taskId, user);
  }

  async attachMedia(taskId: string, stepId: string, mediaId: string, user: PublicUser) {
    await this.getDraft(taskId, user);
    await this.getStep(taskId, stepId);
    const asset = await this.media.findOneBy({ id: mediaId });
    if (!asset) throw new NotFoundException('Media not found');
    if (asset.status !== 'ready') throw new ConflictException('Only files that passed the checks can be attached');
    if (!isVisualMedia(asset)) throw new UnprocessableEntityException('Reference media must be a photo or a video');
    if (await this.stepMedia.existsBy({ stepId, mediaId })) return this.get(taskId, user);

    const last = await this.stepMedia.maximum('position', { stepId });
    await this.stepMedia.insert({ stepId, mediaId, position: (last ?? 0) + 1 });
    await this.touch(taskId);
    return this.get(taskId, user);
  }

  async detachMedia(taskId: string, stepId: string, mediaId: string, user: PublicUser) {
    await this.getDraft(taskId, user);
    await this.getStep(taskId, stepId);
    await this.stepMedia.delete({ stepId, mediaId });
    await this.touch(taskId);
    return this.get(taskId, user);
  }

  // ---- helpers ----

  private async getDraft(id: string, user: PublicUser, message = 'Unpublish the task to edit it') {
    const task = await this.tasks.findOneBy({ id });
    if (!task || !isStaff(user)) throw new NotFoundException('Task not found');
    if (task.status !== 'draft') throw new ConflictException(message);
    return task;
  }

  private async getStep(taskId: string, stepId: string) {
    const step = await this.steps.findOneBy({ id: stepId, taskId });
    if (!step) throw new NotFoundException('Step not found');
    return step;
  }

  private async renumber(repo: Repository<TaskStep>, taskId: string) {
    const steps = await repo.find({ where: { taskId }, order: { position: 'ASC' } });
    for (const [index, step] of steps.entries()) {
      if (step.position !== index + 1) await repo.update({ id: step.id }, { position: index + 1 });
    }
  }

  /** Step changes count as a change to the task (list sorts by updated). */
  private async touch(taskId: string) {
    await this.tasks.update({ id: taskId }, { updatedAt: new Date() });
  }
}
