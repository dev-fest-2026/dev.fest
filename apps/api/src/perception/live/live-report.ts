import { z } from 'zod';
import {
  perceptionModelSchema,
  type PerceptionModelOutput,
} from '@guidelens/shared';

/**
 * EXPERIMENT (experiment/gemini-live-perception, docs/visual-perception/EXPERIMENT-GEMINI-LIVE.md).
 * A Gemini Live session returns its observation as a `report_observation` function call whose
 * arguments are today's perceptionModelSchema, so the existing decide() is reused unchanged.
 * Measured: Live does not enforce enums (it returned "WAITING" outside the enum), so every report
 * is validated here. A report is advisory only: nothing here approves or advances a step.
 */
export const LIVE_REPORT_TOOL = 'report_observation';

/** Function declaration for the Live setup message (JSON Schema form of the existing contract). */
export function liveToolDeclaration() {
  const { $schema: _drop, ...parameters } = z.toJSONSchema(perceptionModelSchema) as Record<string, unknown>;
  return {
    name: LIVE_REPORT_TOOL,
    description:
      'Report what the camera shows now for the current step. Call it every time you are asked for a report.',
    parametersJsonSchema: parameters,
  };
}

export interface ReportContext {
  /** Step generation when the report was requested; bumps on every step change or check. */
  requestedGeneration: number;
  currentGeneration: number;
  requestedAt: number;
  now: number;
  /** Older answers describe a scene that may have moved on. */
  maxAgeMs: number;
}

export type ReportOutcome =
  | { ok: true; data: PerceptionModelOutput }
  | { ok: false; reason: 'STALE_STEP' | 'TOO_OLD' | 'INVALID'; detail?: string };

/** Rejects stale or malformed reports; the caller passes `data` to decide(). */
export function acceptReport(args: unknown, ctx: ReportContext): ReportOutcome {
  if (ctx.requestedGeneration !== ctx.currentGeneration) return { ok: false, reason: 'STALE_STEP' };
  if (ctx.now - ctx.requestedAt > ctx.maxAgeMs) return { ok: false, reason: 'TOO_OLD' };
  const parsed = perceptionModelSchema.safeParse(args);
  if (!parsed.success)
    return { ok: false, reason: 'INVALID', detail: parsed.error.issues[0]?.message };
  return { ok: true, data: parsed.data };
}

export interface FrameGateSettings {
  /** Shortest gap between frames sent to the session. Measured: 3 s matched or beat 1 s. */
  minFrameGapMs: number;
  /** A report prompt is sent at most this often; at most one is unanswered at any time. */
  minPromptGapMs: number;
}

export const DEFAULT_FRAME_GATE: FrameGateSettings = { minFrameGapMs: 3000, minPromptGapMs: 3000 };

/**
 * Backpressure for the stream: frames are dropped, never queued, so an old frame is never sent
 * late. `changed` comes from the existing pixel detector (change.ts): a still scene sends nothing.
 */
export class FrameGate {
  private lastFrame = -Infinity;
  private lastPrompt = -Infinity;
  private pending = false;

  constructor(private readonly s: FrameGateSettings = DEFAULT_FRAME_GATE) {}

  /** Should this camera frame go to the session now? */
  sendFrame(now: number, changed: boolean, periodicDue: boolean): boolean {
    if (!changed && !periodicDue) return false;
    if (now - this.lastFrame < this.s.minFrameGapMs) return false;
    this.lastFrame = now;
    return true;
  }

  /** Ask for a report now? Never while one is unanswered. */
  prompt(now: number): boolean {
    if (this.pending || now - this.lastPrompt < this.s.minPromptGapMs) return false;
    this.pending = true;
    this.lastPrompt = now;
    return true;
  }

  /** A report arrived, or the prompt timed out / the step changed. */
  settle(): void {
    this.pending = false;
  }
}
