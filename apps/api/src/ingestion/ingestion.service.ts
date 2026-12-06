import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  workflowDraftSchema,
  type GenerateWorkflowInput,
  type IngestionState,
  type PublicUser,
} from '@guidelens/shared';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { Attempt } from '../attempts/attempt.entity.js';
import {
  GeminiCallError,
  GeminiNotConfiguredError,
  GeminiOutputError,
  GeminiService,
} from '../gemini/gemini.service.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { isStaff, MediaService } from '../media/media.service.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { Task } from '../tasks/task.entity.js';
import { normaliseDraft, type NormalisedWorkflow } from './normalise.js';
import { INGEST_PROMPT_VERSION, INGEST_SYSTEM_INSTRUCTION, ingestUserPrompt } from './prompts.js';

/** A `processing` record older than this is treated as abandoned (crashed or timed-out request). */
const STALE_AFTER_MS = 5 * 60_000;
/** Ingestion is not real-time: accuracy over speed. 3.5-flash took up to 140 s in the benchmark. */
const GENERATION_TIMEOUT_MS = 240_000;

/** Failure the author can act on: message for the UI and whether retrying may help. */
class IngestionFailure extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly toHttp: (message: string) => Error,
  ) {
    super(message);
  }
}

/**
 * Manual (PDF) → draft workflow (docs/ARCHITECTURE.md §6.1).
 *
 * Synchronous inside the request with persisted status, so the editor can poll and retry
 * (ADR 8, no job queue). A compare-and-set on the task's `ingestion` record lets only one
 * generation run per task, and a finished attempt only writes its result if it is still the
 * latest one. The generated steps replace the task's steps as a draft: the author reviews and
 * publishes them, nothing is published automatically.
 */
@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(TaskStep) private readonly steps: Repository<TaskStep>,
    @InjectRepository(MediaAsset) private readonly media: Repository<MediaAsset>,
    @InjectRepository(Attempt) private readonly attempts: Repository<Attempt>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mediaService: MediaService,
    private readonly gemini: GeminiService,
  ) {}

  async generate(taskId: string, input: GenerateWorkflowInput, user: PublicUser): Promise<void> {
    const { task, source } = await this.checkPreconditions(taskId, input, user);
    const attempt = await this.lock(task, source);

    try {
      const workflow = await this.extract(task, source);
      await this.saveDraft(task, source, workflow, attempt);
    } catch (error) {
      const failure = toFailure(error);
      this.logger.warn(`Ingestion of task ${taskId} failed (attempt ${attempt}): ${failure.message}`);
      await this.finish(taskId, attempt, {
        status: 'failed',
        error: failure.message,
        retryable: failure.retryable,
      });
      throw failure.toHttp(failure.message);
    }
  }

  async state(taskId: string, user: PublicUser): Promise<IngestionState> {
    const task = await this.tasks.findOneBy({ id: taskId });
    if (!task || !isStaff(user)) throw new NotFoundException('Task not found');
    if (!task.ingestion) throw new NotFoundException('No manual has been processed for this task yet');
    return this.withStaleCheck(task.ingestion);
  }

  // ---- steps of a generation ----

  private async checkPreconditions(taskId: string, input: GenerateWorkflowInput, user: PublicUser) {
    const task = await this.tasks.findOne({ where: { id: taskId }, relations: { steps: true } });
    if (!task || !isStaff(user)) throw new NotFoundException('Task not found');
    if (task.status !== 'draft') throw new ConflictException('Unpublish the task to generate its steps');

    const source = await this.media.findOneBy({ id: input.mediaId });
    if (!source) throw new NotFoundException('Manual not found');
    if (source.kind !== 'pdf') throw new UnprocessableEntityException('The manual must be a PDF');
    if (source.status !== 'ready') throw new UnprocessableEntityException('Only files that passed the checks can be used');

    if ((task.steps?.length ?? 0) > 0) {
      if (!input.replaceSteps) {
        throw new ConflictException('This task already has steps. Confirm replacing them to generate new ones.');
      }
      // Replacing steps deletes intern submissions with them (cascade): never do that silently.
      if (await this.attempts.existsBy({ taskId })) {
        throw new ConflictException(
          'Interns have already worked on this task, so its steps cannot be replaced. Create a new task for this manual.',
        );
      }
    }
    return { task, source };
  }

  /** Marks the task as processing unless another fresh generation holds it. Returns the attempt number. */
  private async lock(task: Task, source: MediaAsset): Promise<number> {
    const attempt = (task.ingestion?.attempts ?? 0) + 1;
    const state: IngestionState = {
      status: 'processing',
      sourceMediaId: source.id,
      sourceFilename: source.originalFilename,
      attempts: attempt,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      error: null,
      retryable: false,
      unknowns: [],
      model: null,
      usedFallback: false,
      promptVersion: null,
    };
    const result = await this.tasks
      .createQueryBuilder()
      .update(Task)
      .set({ ingestion: () => 'CAST(:state AS jsonb)' })
      .where('id = :id', { id: task.id })
      .andWhere(
        `(ingestion IS NULL OR ingestion->>'status' <> 'processing' OR (ingestion->>'startedAt')::timestamptz < :staleBefore)`,
        { staleBefore: new Date(Date.now() - STALE_AFTER_MS).toISOString() },
      )
      .setParameter('state', JSON.stringify(state))
      .execute();
    if (result.affected !== 1) throw new ConflictException('A manual is already being processed for this task');
    return attempt;
  }

  private async extract(
    task: Task,
    source: MediaAsset,
  ): Promise<NormalisedWorkflow & { model: string; fallback: boolean }> {
    const pdf = await this.readBytes(source);
    const { data, model, fallback } = await this.gemini.generateStructured({
      job: 'ingest',
      systemInstruction: INGEST_SYSTEM_INSTRUCTION,
      parts: [
        { inlineData: { mimeType: 'application/pdf', data: pdf.toString('base64') } },
        { text: ingestUserPrompt(task, source.pageCount) },
      ],
      schema: workflowDraftSchema,
      timeoutMs: GENERATION_TIMEOUT_MS,
    });
    const workflow = normaliseDraft(data);
    if (workflow.steps.length === 0) {
      throw new IngestionFailure('No steps were found in this manual. Check that it is an assembly manual.', false, (m) =>
        new UnprocessableEntityException(m),
      );
    }
    return { ...workflow, model, fallback };
  }

  /** Replaces the task's steps with the generated ones, if this attempt is still the latest. */
  private async saveDraft(
    task: Task,
    source: MediaAsset,
    workflow: NormalisedWorkflow & { model: string; fallback: boolean },
    attempt: number,
  ) {
    await this.dataSource.transaction(async (tx) => {
      const current = await tx.findOne(Task, { where: { id: task.id }, lock: { mode: 'pessimistic_write' } });
      if (current?.ingestion?.attempts !== attempt || current.status !== 'draft') {
        throw new IngestionFailure('The task changed while the manual was processed. Try again.', true, (m) =>
          new ConflictException(m),
        );
      }
      await tx.delete(TaskStep, { taskId: task.id });
      await tx.insert(
        TaskStep,
        workflow.steps.map((s) => ({ ...s, taskId: task.id })),
      );
      await tx.update(
        Task,
        { id: task.id },
        {
          sourceMediaId: source.id,
          description: current.description.trim() ? current.description : workflow.summary,
          ingestion: {
            ...current.ingestion,
            status: 'ready',
            finishedAt: new Date().toISOString(),
            unknowns: workflow.unknowns,
            model: workflow.model,
            usedFallback: workflow.fallback,
            promptVersion: INGEST_PROMPT_VERSION,
          },
          updatedAt: new Date(),
        },
      );
    });
    this.logger.log(`Task ${task.id}: generated ${workflow.steps.length} steps (attempt ${attempt})`);
  }

  /** Records the outcome of `attempt`, unless a newer attempt has started since. */
  private async finish(taskId: string, attempt: number, patch: Partial<IngestionState>) {
    const task = await this.tasks.findOneBy({ id: taskId });
    if (!task?.ingestion || task.ingestion.attempts !== attempt) return;
    await this.tasks.update(
      { id: taskId },
      { ingestion: { ...task.ingestion, ...patch, finishedAt: new Date().toISOString() } },
    );
  }

  private async readBytes(asset: MediaAsset): Promise<Buffer> {
    const { body } = await this.mediaService.mediaDisk.get(asset.storageKey);
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  /** A crashed request leaves `processing` forever; after the stale window, report it as failed. */
  private withStaleCheck(state: IngestionState): IngestionState {
    if (state.status !== 'processing') return state;
    if (Date.now() - Date.parse(state.startedAt) < STALE_AFTER_MS) return state;
    return { ...state, status: 'failed', error: 'Processing was interrupted. Try again.', retryable: true };
  }
}

function toFailure(error: unknown): IngestionFailure {
  if (error instanceof IngestionFailure) return error;
  if (error instanceof GeminiNotConfiguredError) {
    return new IngestionFailure(error.message, false, (m) => new ServiceUnavailableException(m));
  }
  if (error instanceof GeminiCallError) {
    return new IngestionFailure(error.message, error.retryable, (m) => new BadGatewayException(m));
  }
  if (error instanceof GeminiOutputError) {
    return new IngestionFailure('The AI answer could not be used. Try again.', true, (m) => new BadGatewayException(m));
  }
  return new IngestionFailure('Something went wrong while processing the manual. Try again.', true, (m) =>
    new BadGatewayException(m),
  );
}
