import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  JudgeModelOutput,
  ObservationResult,
  ObserveStepInput,
  PublicUser,
} from '@guidelens/shared';
import { Repository } from 'typeorm';
import { AttemptsService } from '../attempts/attempts.service.js';
import { GeminiService } from '../gemini/gemini.service.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { MediaService } from '../media/media.service.js';
import { toHttpError, VerificationService } from '../verification/verification.service.js';
import { referenceImages } from '../vision/references.js';
import { toVisionStep } from '../vision/vision-input.js';
import { analyseFrame } from './analyse.js';
import { DEFAULT_CONFIRMATIONS, decide } from './decide.js';

function jpegBytes(base64: string): Buffer | null {
  const bytes = Buffer.from(base64, 'base64');
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff ? bytes : null;
}

/**
 * Advisory observation of one live frame (docs/ARCHITECTURE.md §6.3): phase, guidance, recognised
 * change. Stores nothing and never approves or advances; the memory goes back to the client.
 */
@Injectable()
export class PerceptionService {
  private readonly logger = new Logger(PerceptionService.name);
  /** One observation at a time per attempt; an overlapping tick is refused, not queued. */
  private readonly inFlight = new Set<string>();
  /** Stage 2 judgements by their text input (analyse.ts): an unchanged scene is not judged twice. */
  private readonly judgeCache = new Map<string, JudgeModelOutput>();

  constructor(
    private readonly attempts: AttemptsService,
    private readonly gemini: GeminiService,
    private readonly mediaService: MediaService,
    private readonly config: ConfigService,
    private readonly verification: VerificationService,
    @InjectRepository(MediaAsset)
    private readonly media: Repository<MediaAsset>,
  ) {}

  async observe(
    attemptId: string,
    input: ObserveStepInput,
    user: PublicUser,
  ): Promise<ObservationResult> {
    if (this.inFlight.has(attemptId))
      throw new ConflictException('An observation is already running');
    // The step may be about to change: judging it now would spend a request on a stale step.
    if (this.verification.isChecking(attemptId))
      throw new ConflictException('A check is running; observation resumes after it');
    this.inFlight.add(attemptId);
    try {
      return await this.run(attemptId, input, user);
    } finally {
      this.inFlight.delete(attemptId);
    }
  }

  private async run(
    attemptId: string,
    input: ObserveStepInput,
    user: PublicUser,
  ): Promise<ObservationResult> {
    const attempt = await this.attempts.get(attemptId, user);
    if (attempt.internId !== user.id)
      throw new NotFoundException('Attempt not found');
    if (attempt.status !== 'in_progress')
      throw new ConflictException('This attempt is no longer in progress');
    if (input.stepId !== attempt.currentStepId)
      throw new ConflictException('This is not the current step');

    const bytes = jpegBytes(input.frame);
    if (!bytes) throw new BadRequestException('The frame must be a JPEG image');
    const earlier = input.previousFrames.map((f) => {
      const image = jpegBytes(f.frame);
      if (!image) throw new BadRequestException('Every earlier frame must be a JPEG image');
      return { image: { bytes: image, mimeType: 'image/jpeg' }, secondsAgo: f.secondsAgo };
    });

    const context = await this.attempts.context(attemptId, user);
    const step = toVisionStep(context)!;
    const confirmations = Number(
      this.config.get<string>('OBSERVE_CONFIRMATIONS') ?? DEFAULT_CONFIRMATIONS,
    );

    let answer;
    try {
      answer = await analyseFrame(
        this.gemini,
        step,
        { bytes, mimeType: 'image/jpeg' },
        await referenceImages(context, this.media, this.mediaService),
        input.memory,
        earlier,
        this.judgeCache,
      );
    } catch (error) {
      throw toHttpError(error);
    }
    const { result, candidate } = decide(step, answer.data, input.memory, confirmations, input.moving);
    const raw = answer.data;
    this.logger.log(
      `[observe] ${input.trigger}${input.moving ? ' (moving)' : ''}${earlier.length ? ` +${earlier.length} earlier` : ''} step "${step.title}": ${result.phase} (candidate ${candidate}, ${answer.model}${answer.fallback ? ' FALLBACK' : ''}, ${answer.latencyMs} ms)` +
        ` | visibility ${raw.visibility}, activity ${raw.activity}, started ${raw.stepStarted}` +
        ` | criteria ${raw.criteria.map((c) => `${c.criterionId}:${c.status}`).join(' ')}` +
        ` | sees "${result.observedState}"` +
        (result.change ? ` | action "${result.change}"` : '') +
        (raw.mistake ? ` | mistake ${raw.mistake.kind}/${raw.mistake.certainty} "${raw.mistake.evidence}"` : '') +
        // EXPERIMENT (spatial guidance): what the overlay can draw for this look.
        (result.guide ? ` | guide ${result.guide.target} ${result.guide.motion} ${result.guide.certainty} [${result.guide.box2d}]` : raw.guide ? ` | guide dropped (${raw.guide.target})` : '') +
        (result.mistake?.where ? ` | wrong ${result.mistake.where.target} ${result.mistake.where.motion} [${result.mistake.where.box2d}]` : '') +
        ` | says ${result.message ? `"${result.message}"` : '-'} | streak ${result.memory.streak ? `${result.memory.streak.key}x${result.memory.streak.count}` : '-'}`,
    );
    return result;
  }
}
