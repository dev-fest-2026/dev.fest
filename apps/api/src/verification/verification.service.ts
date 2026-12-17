import {
  BadGatewayException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  PublicUser,
  VerificationResult,
  VerifyStepInput,
} from '@guidelens/shared';
import { Repository } from 'typeorm';
import { AttemptsService } from '../attempts/attempts.service.js';
import { StepSubmission } from '../attempts/step-submission.entity.js';
import {
  GeminiBudgetError,
  GeminiCallError,
  GeminiNotConfiguredError,
  GeminiOutputError,
  GeminiService,
} from '../gemini/gemini.service.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { MediaService } from '../media/media.service.js';
import { referenceImages } from '../vision/references.js';
import { toVisionStep } from '../vision/vision-input.js';
import { checkPhoto } from './check.js';
import { VERIFY_PROMPT_VERSION } from './prompts.js';
import { DEFAULT_MIN_CONFIDENCE, judge } from './rules.js';

/**
 * Formal step verification: the only path that approves a step and advances the attempt
 * (docs/ARCHITECTURE.md §6.4). Observation never calls this on its own; the person asks for it.
 */
@Injectable()
export class VerificationService {
  private readonly logger = new Logger(VerificationService.name);
  /** One verification at a time per attempt (single API instance in the prototype). */
  private readonly inFlight = new Set<string>();

  constructor(
    private readonly attempts: AttemptsService,
    private readonly gemini: GeminiService,
    private readonly mediaService: MediaService,
    private readonly config: ConfigService,
    @InjectRepository(StepSubmission)
    private readonly submissions: Repository<StepSubmission>,
    @InjectRepository(MediaAsset)
    private readonly media: Repository<MediaAsset>,
  ) {}

  /** True while a formal check runs for the attempt (observation waits for it). */
  isChecking(attemptId: string): boolean {
    return this.inFlight.has(attemptId);
  }

  async verify(
    attemptId: string,
    input: VerifyStepInput,
    user: PublicUser,
  ): Promise<VerificationResult> {
    if (this.inFlight.has(attemptId))
      throw new ConflictException(
        'A check is already running for this attempt',
      );
    this.inFlight.add(attemptId);
    try {
      return await this.run(attemptId, input, user);
    } finally {
      this.inFlight.delete(attemptId);
    }
  }

  private async run(
    attemptId: string,
    input: VerifyStepInput,
    user: PublicUser,
  ): Promise<VerificationResult> {
    const attempt = await this.attempts.get(attemptId, user);
    if (attempt.internId !== user.id)
      throw new NotFoundException('Attempt not found');
    if (attempt.status !== 'in_progress')
      throw new ConflictException('This attempt is no longer in progress');
    if (input.stepId !== attempt.currentStepId)
      throw new ConflictException('This is not the current step');

    const context = await this.attempts.context(attemptId, user);
    const step = toVisionStep(context)!;
    const submission = await this.submissions.findOne({
      where: { attemptId, stepId: input.stepId },
      order: { createdAt: 'DESC' },
    });
    if (submission?.status !== 'pending')
      throw new ConflictException('Send a photo of this step first');

    const result = (
      fields: Omit<VerificationResult, 'stepId' | 'attempt'>,
      updated = attempt,
    ) =>
      this.attempts
        .toDto(updated)
        .then((dto) => ({ stepId: input.stepId, ...fields, attempt: dto }));

    // Manual checks first: no point spending a model call while they are unconfirmed.
    const unconfirmed = context.manualChecks.filter(
      (m) => !input.confirmedManualChecks.includes(m.id),
    );
    if (unconfirmed.length > 0) {
      return result({
        outcome: 'NEEDS_CONFIRMATION',
        checks: [],
        message: 'Confirm the checks the camera cannot see.',
        unconfirmedManualChecks: unconfirmed.map((m) => m.id),
      });
    }

    const photo = await this.media.findOneByOrFail({ id: submission.mediaId });
    if (photo.kind !== 'image') {
      throw new UnprocessableEntityException(
        'The AI check needs a photo. Your instructor checks videos.',
      );
    }
    let answer;
    try {
      answer = await checkPhoto(
        this.gemini,
        step,
        {
          bytes: await this.mediaService.readBytes(photo),
          mimeType: photo.contentType,
        },
        await referenceImages(context, this.media, this.mediaService),
      );
    } catch (error) {
      throw toHttpError(error);
    }
    const minConfidence = Number(
      this.config.get<string>('VERIFY_MIN_CONFIDENCE') ??
        DEFAULT_MIN_CONFIDENCE,
    );
    const verdict = judge(step.criteria, answer.data, { minConfidence, fallback: answer.fallback });
    this.logger.log(
      `[verify] step "${step.title}": ${verdict.outcome} (${answer.model}${answer.fallback ? ' FALLBACK' : ''}, ${answer.latencyMs} ms)` +
        ` | ${verdict.checks.map((c) => `${c.criterionId}:${c.result} ${c.confidence} "${c.evidence}"`).join(' | ')}` +
        ` | says "${verdict.message}"`,
    );

    const decided =
      verdict.outcome === 'APPROVED' || verdict.outcome === 'REJECTED';
    const aiResult: Record<string, unknown> = {
      outcome: verdict.outcome,
      checks: verdict.checks,
      correctiveInstruction: answer.data.correctiveInstruction,
      confirmedManualChecks: input.confirmedManualChecks,
      model: answer.model,
      fallback: answer.fallback,
      latencyMs: answer.latencyMs,
      promptVersion: VERIFY_PROMPT_VERSION,
      checkedAt: new Date().toISOString(),
    };
    const persisted = await this.submissions.createQueryBuilder()
      .update()
      .set({
        status:
          verdict.outcome === 'APPROVED'
            ? 'approved'
            : verdict.outcome === 'REJECTED'
              ? 'rejected'
              : 'pending',
        reviewerNote:
          verdict.outcome === 'REJECTED'
            ? verdict.message
            : submission.reviewerNote,
        reviewedAt: decided ? new Date() : null,
        aiResult: () => ':aiResult',
      })
      .where({ id: submission.id, status: 'pending', mediaId: photo.id })
      .setParameter('aiResult', JSON.stringify(aiResult))
      .execute();
    if (persisted.affected !== 1)
      throw new ConflictException('The proof changed during verification. Check the current photo again.');
    const updated =
      verdict.outcome === 'APPROVED'
        ? await this.attempts.advance(attemptId)
        : await this.attempts.get(attemptId, user);
    return result({ ...verdict, unconfirmedManualChecks: [] }, updated);
  }
}

/** A failed model call is "unavailable", never a pass: nothing is stored or advanced. */
export function toHttpError(error: unknown): Error {
  if (error instanceof GeminiBudgetError)
    return new HttpException(error.message, HttpStatus.TOO_MANY_REQUESTS);
  if (error instanceof GeminiNotConfiguredError)
    return new ServiceUnavailableException(error.message);
  if (error instanceof GeminiCallError)
    return new BadGatewayException(
      'The AI check is unavailable right now. Try again.',
    );
  if (error instanceof GeminiOutputError)
    return new BadGatewayException(
      'The AI answer could not be used. Try again.',
    );
  return error instanceof Error ? error : new Error(String(error));
}
