import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  Attempt as AttemptDto,
  PublicUser,
  StepContext,
  TaskStep as TaskStepDto,
} from '@guidelens/shared';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { isStaff, isVisualMedia } from '../media/media.service.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { Task } from '../tasks/task.entity.js';
import { TaskVersion } from '../tasks/task-version.entity.js';
import { fromSnapshot } from '../tasks/tasks.mapper.js';
import { Attempt } from './attempt.entity.js';
import { toAttemptDto } from './attempts.mapper.js';
import { StepSubmission } from './step-submission.entity.js';

const RELATIONS = { taskVersion: true, submissions: { media: true } } as const;

/**
 * Rules:
 * - An intern starts a published task; starting it again resumes the attempt in progress.
 * - An attempt is pinned to the task's latest published TaskVersion when it starts. Its steps,
 *   step ids and criteria come from that version only, whatever happens to the task later.
 * - Proof for a step is a file the intern uploaded that passed the checks, used nowhere else.
 * - A pending proof can be replaced (retake); an approved one can't. A rejected one needs a new one.
 * - Only the owner submits; the owner and staff can read an attempt.
 */
@Injectable()
export class AttemptsService {
  constructor(
    @InjectRepository(Attempt) private readonly attempts: Repository<Attempt>,
    @InjectRepository(StepSubmission)
    private readonly submissions: Repository<StepSubmission>,
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(TaskVersion)
    private readonly versions: Repository<TaskVersion>,
    @InjectRepository(StepMedia)
    private readonly stepMedia: Repository<StepMedia>,
    @InjectRepository(MediaAsset)
    private readonly media: Repository<MediaAsset>,
  ) {}

  async start(
    taskId: string,
    user: PublicUser,
  ): Promise<{ attempt: Attempt; created: boolean }> {
    const task = await this.tasks.findOneBy({ id: taskId });
    if (!task || task.status !== 'published')
      throw new NotFoundException('Task not found');

    const existing = await this.attempts.findOne({
      where: { taskId, internId: user.id, status: 'in_progress' },
      relations: RELATIONS,
    });
    if (existing) return { attempt: existing, created: false };

    const version = await this.versions.findOne({
      where: { taskId },
      order: { version: 'DESC' },
    });
    if (!version) throw new NotFoundException('Task not found');
    const saved = await this.attempts.save(
      this.attempts.create({
        taskId,
        taskVersionId: version.id,
        internId: user.id,
        currentStepId: version.steps[0]?.id ?? null,
      }),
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
    if (attempt.internId !== user.id && !isStaff(user))
      throw new NotFoundException('Attempt not found');
    return attempt;
  }

  async submit(
    attemptId: string,
    stepId: string,
    mediaId: string,
    user: PublicUser,
  ): Promise<Attempt> {
    const attempt = await this.get(attemptId, user);
    if (attempt.internId !== user.id)
      throw new ForbiddenException(
        'Only the intern doing the task can submit proof',
      );
    if (attempt.status !== 'in_progress')
      throw new ConflictException('This attempt is no longer in progress');

    if (!attempt.taskVersion!.steps.some((s) => s.id === stepId))
      throw new NotFoundException('Step not found');

    const asset = await this.media.findOneBy({ id: mediaId });
    if (!asset || asset.uploadedById !== user.id)
      throw new NotFoundException('Media not found');
    if (!isVisualMedia(asset))
      throw new UnprocessableEntityException(
        'Proof must be a photo or a video',
      );
    if (asset.status !== 'ready') {
      throw new UnprocessableEntityException(
        'Only files that passed the checks can be submitted',
      );
    }
    const [usedBySubmission, usedByStep] = await Promise.all([
      this.submissions.existsBy({ mediaId }),
      this.stepMedia.existsBy({ mediaId }),
    ]);
    if (usedBySubmission || usedByStep)
      throw new ConflictException('This file is already used');

    const latest = await this.submissions.findOne({
      where: { attemptId, stepId },
      order: { createdAt: 'DESC' },
    });
    if (latest?.status === 'approved')
      throw new ConflictException('This step is already approved');
    if (latest?.status === 'pending') {
      const updated = await this.submissions.update(
        { id: latest.id, status: 'pending', mediaId: latest.mediaId },
        { mediaId, aiResult: null },
      );
      if (updated.affected !== 1)
        throw new ConflictException('The proof changed. Refresh the step and try again.');
    } else {
      await this.submissions.save(
        this.submissions.create({ attemptId, stepId, mediaId }),
      );
    }

    // Proof alone never advances: the step moves on only when verification approves it.
    return this.load(attemptId);
  }

  /**
   * After a step decision: the current step becomes the first one not approved; when every
   * step is approved the attempt is completed (docs/ARCHITECTURE.md §6.4–6.5).
   */
  async advance(attemptId: string): Promise<Attempt> {
    const attempt = await this.load(attemptId);
    const next = await this.nextStepId(attempt);
    await this.attempts.update(
      { id: attemptId },
      next === null
        ? { currentStepId: null, status: 'completed', completedAt: new Date() }
        : { currentStepId: next },
    );
    return this.load(attemptId);
  }

  /** The attempt with its pinned steps (reference media loaded). */
  async toDto(attempt: Attempt): Promise<AttemptDto> {
    return toAttemptDto(attempt, await this.pinnedSteps(attempt.taskVersion!));
  }

  /** The current step with everything needed to guide and verify it (see StepContext). */
  async context(id: string, user: PublicUser): Promise<StepContext> {
    const attempt = await this.get(id, user);
    const version = attempt.taskVersion!;
    const steps = await this.pinnedSteps(version);
    const index = steps.findIndex((s) => s.id === attempt.currentStepId);
    const step = index >= 0 ? steps[index]! : null;
    const previous = index > 0 ? steps[index - 1]! : null;
    const next =
      index >= 0 && index + 1 < steps.length ? steps[index + 1]! : null;
    return {
      attemptId: attempt.id,
      taskId: attempt.taskId,
      taskTitle: version.title,
      taskVersion: version.version,
      stepCount: steps.length,
      step,
      previousStep: previous && {
        id: previous.id,
        position: previous.position,
        title: previous.title,
        expectedResult: previous.expectedResult,
      },
      nextStep: next && {
        id: next.id,
        position: next.position,
        title: next.title,
        instruction: next.instruction,
      },
      manualChecks: (step?.manualChecks ?? []).map((text, i) => ({
        id: `m${i + 1}`,
        text,
      })),
      commonMistakes: (step?.commonMistakes ?? []).map((text, i) => ({
        id: `x${i + 1}`,
        text,
      })),
      sourcePage:
        version.sourceMediaId && step?.referencePage
          ? { mediaId: version.sourceMediaId, page: step.referencePage }
          : null,
    };
  }

  private async pinnedSteps(version: TaskVersion): Promise<TaskStepDto[]> {
    const ids = [...new Set(version.steps.flatMap((s) => s.mediaIds))];
    const media = ids.length ? await this.media.findBy({ id: In(ids) }) : [];
    return fromSnapshot(version.steps, new Map(media.map((m) => [m.id, m])));
  }

  /** The first step (by position) whose latest submission is not approved (missing, pending or rejected). */
  private async nextStepId(attempt: Attempt): Promise<string | null> {
    const submissions = await this.submissions.find({
      where: { attemptId: attempt.id },
      order: { createdAt: 'ASC' },
    });
    const latest = new Map(submissions.map((s) => [s.stepId, s.status]));
    return (
      attempt.taskVersion!.steps.find((s) => latest.get(s.id) !== 'approved')
        ?.id ?? null
    );
  }

  private async load(id: string): Promise<Attempt> {
    const attempt = await this.attempts.findOne({
      where: { id },
      relations: RELATIONS,
    });
    if (!attempt) throw new NotFoundException('Attempt not found');
    return attempt;
  }
}
