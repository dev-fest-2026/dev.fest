import { ConflictException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GoogleGenAI, MediaResolution, Modality } from '@google/genai';
import type { JudgeModelOutput, LiveContext, LiveEvent, LiveReportInput, LiveSession, ObservationResult, PublicUser } from '@guidelens/shared';
import { AttemptsService } from '../../attempts/attempts.service.js';
import { VerificationService } from '../../verification/verification.service.js';
import { toVisionStep } from '../../vision/vision-input.js';
import { GeminiService } from '../../gemini/gemini.service.js';
import { judgeParts } from '../analyse.js';
import { decide } from '../decide.js';
import { LIVE_SYSTEM_INSTRUCTION, partsContextText } from '../prompts.js';
import { acceptReport, guardCriteria, liveToolDeclaration } from './live-report.js';

export const DEFAULT_LIVE_MODEL = 'gemini-3.8-live';
/**
 * Trim the session's context at this many tokens (down to half). Without it the context grew to
 * ~70K tokens in 13 min and each report slowed from 2.3 s to 5.5 s; with 20K it stayed at 1.5 s
 * with the same accuracy (docs/visual-perception/EXPERIMENT-GEMINI-LIVE.md). 0 = the API default.
 */
export const DEFAULT_LIVE_COMPRESSION_TOKENS = 20_000;
const LIVE_WS =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

/**
 * EXPERIMENT: Gemini Live observer support. Issues ephemeral tokens with the config locked here,
 * gives the step context for a running session, and turns a Live report into an ObservationResult
 * with the same decide() as /observe. Stores nothing; never approves or advances.
 */
@Injectable()
export class LiveService {
  private readonly logger = new Logger('LiveObserver');
  private client?: GoogleGenAI;

  constructor(
    private readonly attempts: AttemptsService,
    private readonly config: ConfigService,
    private readonly verification: VerificationService,
    private readonly gemini: GeminiService,
  ) {}

  /** Stage-2 judgements by step and part states: an unchanged scene costs no call. */
  private readonly judgeCache = new Map<string, JudgeModelOutput>();

  private compression() {
    const raw = this.config.get<string>('LIVE_COMPRESSION_TRIGGER_TOKENS');
    const tokens = raw === undefined || raw.trim() === '' ? DEFAULT_LIVE_COMPRESSION_TOKENS : Number(raw);
    if (!Number.isFinite(tokens) || tokens <= 0) return { slidingWindow: {} };
    return { triggerTokens: String(tokens), slidingWindow: { targetTokens: String(Math.round(tokens / 2)) } };
  }

  private model() {
    return this.config.get<string>('GEMINI_LIVE_MODEL')?.trim() || DEFAULT_LIVE_MODEL;
  }

  private async current(attemptId: string, user: PublicUser) {
    const attempt = await this.attempts.get(attemptId, user);
    if (attempt.internId !== user.id) throw new NotFoundException('Attempt not found');
    if (attempt.status !== 'in_progress') throw new ConflictException('This attempt is no longer in progress');
    return attempt;
  }

  async session(attemptId: string, user: PublicUser): Promise<LiveSession> {
    await this.current(attemptId, user);
    const apiKey = this.config.get<string>('GEMINI_API_KEY');
    if (!apiKey) throw new ServiceUnavailableException('Gemini is not configured');
    this.client ??= new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1alpha' } });
    const now = Date.now();
    const expiresAt = new Date(now + 30 * 60_000).toISOString();
    const model = this.model();
    const token = await this.client.authTokens.create({
      config: {
        uses: 1, // resuming the session does not count as a use
        expireTime: expiresAt,
        newSessionExpireTime: new Date(now + 60_000).toISOString(),
        liveConnectConstraints: {
          model,
          config: {
            responseModalities: [Modality.AUDIO], // the audio is never played: only tool calls are used
            temperature: 0,
            // Measured on stills: part states 47/50 at high resolution vs 40/50 at the default.
            mediaResolution: MediaResolution.MEDIA_RESOLUTION_HIGH,
            systemInstruction: LIVE_SYSTEM_INSTRUCTION,
            tools: [{ functionDeclarations: [liveToolDeclaration()] }],
            contextWindowCompression: this.compression(),
            sessionResumption: {},
          },
        },
      },
    });
    if (!token.name) throw new ServiceUnavailableException('No Live token');
    return { token: token.name, model, url: LIVE_WS, expiresAt };
  }

  /** The attempt's current step, or 409 when it has none (not started yet, or finished). */
  private async step(attemptId: string, user: PublicUser) {
    const step = toVisionStep(await this.attempts.context(attemptId, user));
    if (!step) throw new ConflictException('This attempt has no current step');
    return step;
  }

  async context(attemptId: string, user: PublicUser): Promise<LiveContext> {
    const attempt = await this.current(attemptId, user);
    const step = await this.step(attemptId, user);
    // Only the objects to look for: the expected result stays with the server's judge.
    return { stepId: attempt.currentStepId!, text: `STEP ${partsContextText(step)}` };
  }

  async report(attemptId: string, input: LiveReportInput, user: PublicUser): Promise<ObservationResult> {
    const attempt = await this.current(attemptId, user);
    // A report for an earlier step can never shape the current one.
    if (input.stepId !== attempt.currentStepId) throw new ConflictException('This is not the current step');
    if (this.verification.isChecking(attemptId)) throw new ConflictException('A check is running');
    const accepted = acceptReport(
      input.report,
      input.latencyMs,
      Number(this.config.get<string>('LIVE_MAX_REPORT_AGE_MS') ?? 8000),
    );
    if (!accepted.ok) {
      this.log(input, { rejected: accepted.reason, detail: accepted.detail });
      throw new UnprocessableEntityException(`Live report rejected: ${accepted.reason}`);
    }
    const step = await this.step(attemptId, user);
    const judged = await judgeParts(
      this.gemini,
      step,
      { data: accepted.data, model: 'live', latencyMs: input.latencyMs, fallback: false },
      input.memory,
      this.judgeCache,
    );
    const { report, flags } = guardCriteria(judged.data);
    const confirmations = Number(this.config.get<string>('LIVE_OBSERVE_CONFIRMATIONS') ?? 2);
    const { result, candidate } = decide(step, report, input.memory, confirmations, input.moving);
    this.log(input, {
      step: step.title,
      judgeMs: judged.latencyMs - input.latencyMs, // 0 = cached judgement
      phase: result.phase,
      candidate,
      criteria: Object.fromEntries(report.criteria.map((c) => [c.criterionId, c.status])),
      guard: flags,
      change: result.change,
      sees: result.observedState,
      objects: report.objects.map((o) => `${o.label}:${o.presence}${o.box2d ? '+box' : ''}`),
      activity: report.activity,
      started: report.stepStarted,
      says: result.message,
      // EXPERIMENT (spatial guidance): what the overlay can draw for this report.
      guide: result.guide && `${result.guide.target} ${result.guide.motion} ${result.guide.certainty}`,
      wrong: result.mistake?.where ? `${result.mistake.where.target} ${result.mistake.where.motion}` : null,
      streak: result.memory.streak,
    });
    return result;
  }

  async event(attemptId: string, input: LiveEvent, user: PublicUser): Promise<void> {
    const attempt = await this.attempts.get(attemptId, user);
    if (attempt.internId !== user.id) throw new NotFoundException('Attempt not found');
    this.logger.log(`[live-event] ${JSON.stringify({ t: new Date().toISOString(), ...input })}`);
  }

  /** One JSON line per report, so live and shadow runs can be compared with a script. */
  private log(input: LiveReportInput, fields: Record<string, unknown>) {
    this.logger.log(
      `[live-observe] ${JSON.stringify({
        t: new Date().toISOString(),
        capturedAt: input.capturedAt,
        mode: input.mode,
        trigger: input.trigger,
        moving: input.moving,
        stepId: input.stepId,
        latencyMs: input.latencyMs,
        framesSent: input.framesSent,
        totalTokens: input.totalTokens,
        ...fields,
        heartbeat: input.shadowOf,
      })}`,
    );
  }
}
