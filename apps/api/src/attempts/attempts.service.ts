import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { PublicUser, StepContext } from '@guidelens/shared';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { isStaff, isVisualMedia } from '../media/media.service.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { Task } from '../tasks/task.entity.js';
import { toStepDto } from '../tasks/tasks.mapper.js';
import { Attempt } from './attempt.entity.js';
import { StepSubmission } from './step-submission.entity.js';

const RELATIONS = { task: true, submissions: { media: true } } as const;

/**
 * Rules:
 * - An intern starts a published task; starting it again resumes the attempt in progress.
 * - Proof for a step is a file the intern uploaded that passed the checks, used nowhere else.
 * - A pending proof can be replaced (retake); an approved one can't. A rejected one needs a new one.
 * - Only the owner submits; the owner and staff can read an attempt.
 */
@Injectable()
export class AttemptsService {
  constructor(
    @InjectRepository(Attempt) private readonly attempts: Repository<Attempt>,
    @InjectRepository(StepSubmission) private readonly submissions: Repository<StepSubmission>,
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(TaskStep) private readonly steps: Repository<TaskStep>,
    @InjectRepository(StepMedia) private readonly stepMedia: Repository<StepMedia>,
    @InjectRepository(MediaAsset) private readonly media: Repository<MediaAsset>,
  ) {}

  async start(taskId: string, user: PublicUser): Promise<{ attempt: Attempt; created: boolean }> {
    const task = await this.tasks.findOne({ where: { id: taskId }, relations: { steps: true } });
    if (!task || task.status !== 'published') throw new NotFoundException('Task not found');

    const existing = await this.attempts.findOne({
      where: { taskId, internId: user.id, status: 'in_progress' },
      relations: RELATIONS,
    });
    if (existing) return { attempt: existing, created: false };

    const first = [...(task.steps ?? [])].sort((a, b) => a.position - b.position)[0];
    const saved = await this.attempts.save(
      this.attempts.create({ taskId, internId: user.id, currentStepId: first?.id ?? null }),
    );
    return { attempt: await this.load(saved.id), created: true };
  }

  async listMine(user: PublicUser, taskId?: string): Promise<Attempt[]> {
    return this.attempts.find({
      where: { internId: user.id, ...(taskId ? { taskId } : {}) },
      relations: RELATIONS,
      order: { startedAt: 'DESC' },
    });
  }

  async get(id: string, user: PublicUser): Promise<Attempt> {
    const attempt = await this.load(id);
    if (attempt.internId !== user.id && !isStaff(user)) throw new NotFoundException('Attempt not found');
    return attempt;
  }

  async submit(attemptId: string, stepId: string, mediaId: string, user: PublicUser): Promise<Attempt> {
    const attempt = await this.get(attemptId, user);
    if (attempt.internId !== user.id) throw new ForbiddenException('Only the intern doing the task can submit proof');
    if (attempt.status !== 'in_progress') throw new ConflictException('This attempt is no longer in progress');

    const step = await this.steps.findOneBy({ id: stepId, taskId: attempt.taskId });
    if (!step) throw new NotFoundException('Step not found');

    const asset = await this.media.findOneBy({ id: mediaId });
    if (!asset || asset.uploadedById !== user.id) throw new NotFoundException('Media not found');
    if (!isVisualMedia(asset)) throw new UnprocessableEntityException('Proof must be a photo or a video');
    if (asset.status !== 'ready') {
      throw new UnprocessableEntityException('Only files that passed the checks can be submitted');
    }
    const [usedBySubmission, usedByStep] = await Promise.all([
      this.submissions.existsBy({ mediaId }),
      this.stepMedia.existsBy({ mediaId }),
    ]);
    if (usedBySubmission || usedByStep) throw new ConflictException('This file is already used');

    const latest = await this.submissions.findOne({
      where: { attemptId, stepId },
      order: { createdAt: 'DESC' },
    });
    if (latest?.status === 'approved') throw new ConflictException('This step is already approved');
    if (latest?.status === 'pending') {
      await this.submissions.update({ id: latest.id }, { mediaId });
    } else {
      await this.submissions.save(this.submissions.create({ attemptId, stepId, mediaId }));
    }

    await this.attempts.update({ id: attemptId }, { currentStepId: await this.nextStepId(attempt) });
    return this.load(attemptId);
  }

  /** The current step with everything needed to guide and verify it (see StepContext). */
  async context(id: string, user: PublicUser): Promise<StepContext> {
    const attempt = await this.get(id, user);
    const steps = await this.steps.find({
      where: { taskId: attempt.taskId },
      relations: { media: { media: true } },
      order: { position: 'ASC' },
    });
    const index = steps.findIndex((s) => s.id === attempt.currentStepId);
    const previous = index > 0 ? steps[index - 1]! : null;
    return {
      attemptId: attempt.id,
      taskId: attempt.taskId,
      taskTitle: attempt.task?.title ?? '',
      stepCount: steps.length,
      step: index >= 0 ? toStepDto(steps[index]!) : null,
      previousStep: previous && {
        id: previous.id,
        position: previous.position,
        title: previous.title,
        expectedResult: previous.expectedResult,
      },
    };
  }

  /** The first step (by position) whose latest submission is missing or rejected. */
  private async nextStepId(attempt: Attempt): Promise<string | null> {
    const [steps, submissions] = await Promise.all([
      this.steps.find({ where: { taskId: attempt.taskId }, order: { position: 'ASC' } }),
      this.submissions.find({ where: { attemptId: attempt.id }, order: { createdAt: 'ASC' } }),
    ]);
    const latest = new Map(submissions.map((s) => [s.stepId, s.status]));
    return steps.find((s) => (latest.get(s.id) ?? 'rejected') === 'rejected')?.id ?? null;
  }

  private async load(id: string): Promise<Attempt> {
    const attempt = await this.attempts.findOne({ where: { id }, relations: RELATIONS });
    if (!attempt) throw new NotFoundException('Attempt not found');
    return attempt;
  }
}
