import type { ObservationPhase, ObservationResult, ObserveTrigger, StepMemory } from '@guidelens/shared';
import { alignedChangedShare, changedShare, motion, type Thumb } from './change';
import { nextLook, type LookSettings } from './schedule';
import type { SignalCue } from './signals';

/**
 * Heartbeat controller (guide 04 §4B, ARCHITECTURE §6.3): samples the camera every SAMPLE_MS, asks
 * schedule.ts whether to look, and sends at most one observation at a time. Plain TypeScript with
 * injected camera and API, so the rules below are tested with fake timers (heartbeat.test.ts):
 *
 * - one look in flight; it is claimed before the first await (H1, H2);
 * - pause reasons (a check, speech, a hidden tab, watching off, signed out) stop new looks (H3, H6);
 * - every step change, check or stop bumps a generation, so a late answer is dropped (H3, H4, H7);
 * - failures back off: 6 s, 12 s, then 15 s between automatic looks; 409 asks the page to resync,
 *   401 pauses, 429 (request budget used up) stops looking (H5).
 */
export const SAMPLE_MS = 400;

/** Wait before the next automatic look after `failures` failed looks in a row (guide §4B). */
export const backoffMs = (failures: number) => Math.min(15_000, 3_000 * 2 ** Math.min(failures, 3));

/** Streak keys of a mistake the server saw but has not confirmed yet (decide.ts). */
const UNCONFIRMED_MISTAKE = /^(KNOWN|PREMATURE|UNEXPECTED|VIOLATED):/;
const needsConfirmation = (memory: StepMemory | null) =>
  !!memory?.streak && !memory.streak.confirmed && UNCONFIRMED_MISTAKE.test(memory.streak.key);

export type PauseReason = 'check' | 'speech' | 'hidden' | 'off' | 'auth';
/** Reasons that also block "Look now". */
const BLOCKS_MANUAL: PauseReason[] = ['check', 'auth'];

export type Capture = { frame: string } | { skipped: 'dark' | 'blurry' };
export type HeartbeatError = 'budget' | 'conflict' | 'auth' | 'failed';

export interface ObserveRequest {
  stepId: string;
  frame: string;
  memory: StepMemory | null;
  trigger: ObserveTrigger;
  moving: boolean;
}

export interface HeartbeatDeps {
  now: () => number;
  /** A grey thumbnail of the current camera frame (change.ts), or null before the first frame. */
  sample: () => Thumb | null;
  /** A compressed frame for the model, or why the frame is not worth sending. */
  capture: (moving: boolean) => Promise<Capture>;
  observe: (request: ObserveRequest) => Promise<ObservationResult>;
  onBusy: (busy: boolean) => void;
  onResult: (result: ObservationResult) => void;
  onSkipped: (reason: 'dark' | 'blurry', moving: boolean) => void;
  onError: (kind: HeartbeatError, message: string) => void;
  /** The live picture still matches (true) or no longer matches (false) the last observed frame. */
  onScene: (matches: boolean) => void;
  /** EXPERIMENT (signals.ts): cue of a hand or flow source for this sample; absent in `pixel` mode. */
  signals?: (now: number) => SignalCue | undefined;
}

const statusOf = (error: unknown) =>
  typeof error === 'object' && error !== null && 'status' in error ? (error as { status: unknown }).status : undefined;

export class Heartbeat {
  private timer: ReturnType<typeof setInterval> | null = null;
  private generation = 0;
  private busy = false;
  private stopped = false;
  private budgetOut = false;
  private readonly paused = new Set<PauseReason>();
  private failures = 0;
  private retryAt = 0;
  private lastLookAt: number;
  private movedAt = 0;
  private previous: Thumb | null = null;
  /** Thumbnail of the frame the last answer is about (or the step's baseline). */
  private observed: Thumb | null = null;
  private memory: StepMemory | null = null;
  private phase: ObservationPhase | undefined;
  /** Looks in a row that brought nothing new: periodic looks back off while it grows. */
  private repeats = 0;
  private sceneMatches: boolean | null = null;
  /** EXPERIMENT: camera drift (thumbnail px) since the observed frame, from a flow source. */
  private drift = { dx: 0, dy: 0 };
  /** EXPERIMENT: counts cues whose drift was not measured well; equal to `taintObserved` while every
   * drift since the observed frame is trusted. */
  private taint = 0;
  private taintObserved = 0;
  /** EXPERIMENT diagnostics (replay harness): the last sample's inputs to the change test. */
  diag: { observed: Thumb; current: Thumb; share: number; lookShare: number; drift: { dx: number; dy: number } } | null = null;

  constructor(
    private stepId: string,
    private readonly settings: LookSettings,
    private readonly deps: HeartbeatDeps,
  ) {
    this.lastLookAt = deps.now();
  }

  start(): void {
    if (this.timer || this.stopped) return;
    this.timer = setInterval(() => this.tick(), SAMPLE_MS);
  }

  /** End of the session or unmount: no new look, no late answer, no callback (H7). */
  stop(): void {
    this.stopped = true;
    this.generation++;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** A new step starts with a clean memory; the picture at that moment is its baseline (H4). */
  setStep(stepId: string): void {
    if (stepId === this.stepId) return;
    this.stepId = stepId;
    this.generation++;
    this.memory = null;
    this.phase = undefined;
    this.repeats = 0;
    this.observed = this.previous;
    this.drift = { dx: 0, dy: 0 };
    this.taintObserved = this.taint;
  }

  pause(reason: PauseReason): void {
    if (this.paused.has(reason)) return;
    this.paused.add(reason);
    // An answer that arrives once a check has started is about a picture the check replaces.
    if (reason === 'check') this.generation++;
  }

  resume(reason: PauseReason): void {
    if (!this.paused.delete(reason)) return;
    // After a check the gap counts again, so the next look sees the new state.
    if (reason === 'check') this.lastLookAt = this.deps.now();
  }

  /** "Look now": skips the schedule and the back-off, not the single-flight gate or a check. */
  lookNow(): void {
    if (BLOCKS_MANUAL.some((r) => this.paused.has(r))) return;
    void this.look('MANUAL', false);
  }

  /** One sample: change detection on the thumbnail, then maybe one look. */
  tick(): void {
    if (this.stopped) return;
    const now = this.deps.now();
    const current = this.deps.sample();
    if (!current) return;
    const moving = !!this.previous && motion(current, this.previous) > this.settings.motionLevel;
    if (moving) this.movedAt = now;
    this.previous = current;
    this.observed ??= current; // baseline when the camera opens: no call for the first picture
    const share = changedShare(this.observed, current);
    // Boxes need the same view, so the scene test ignores drift compensation.
    this.reportScene(!moving && share <= this.settings.changeShare);

    const signal = this.deps.signals?.(now); // every sample, so tracking stays continuous
    const cue = signal?.withPixels && moving ? { ...signal, moving: true } : signal;
    if (cue?.shift) this.drift = { dx: this.drift.dx + cue.shift.dx, dy: this.drift.dy + cue.shift.dy };
    if (cue?.shift && cue.shiftTrusted === false) this.taint++;
    // With a known camera drift, a view that only moved is not a new state. Compensation only ever
    // lowers the share, so a wrong drift (a large hand taken for the camera) cannot invent a change.
    // While a flow source measured every camera move since the observed frame, the comparison also
    // tolerates edges off by a sub-pixel amount (alignedChangedShare). Otherwise the plain ±3 px test
    // stays, centred on the drift when there is one.
    const drifted = Math.abs(this.drift.dx) >= 0.5 || Math.abs(this.drift.dy) >= 0.5;
    const trusted = cue?.shiftTrusted !== undefined && this.taint === this.taintObserved;
    const compensated = trusted
      ? alignedChangedShare(this.observed, current, this.drift)
      : drifted
        ? changedShare(this.observed, current, undefined, undefined, undefined, this.drift)
        : share;
    const lookShare = Math.min(share, compensated);
    this.diag = { observed: this.observed, current, share, lookShare, drift: { ...this.drift } };
    if (this.busy || this.budgetOut || this.paused.size > 0 || now < this.retryAt) return;
    const decision = nextLook(
      {
        now,
        lastLookAt: this.lastLookAt,
        lastMotionAt: this.movedAt,
        changedShare: lookShare,
        mistakePending: needsConfirmation(this.memory),
        repeats: this.repeats,
        phase: this.phase,
        cue,
      },
      this.settings,
    );
    if (decision.look) void this.look(decision.trigger, decision.moving);
  }

  private reportScene(matches: boolean): void {
    if (matches === this.sceneMatches) return;
    this.sceneMatches = matches;
    this.deps.onScene(matches);
  }

  private async look(trigger: ObserveTrigger, moving: boolean): Promise<void> {
    if (this.busy || this.stopped || this.budgetOut) return;
    this.busy = true; // claimed before any await: one look at a time
    this.deps.onBusy(true);
    const generation = this.generation;
    const current = () => generation === this.generation;
    let sent = false;
    // The thumbnail of the frame being sent: what the answer (and its boxes) will be about.
    const snapshot = this.deps.sample() ?? this.previous;
    const driftAtSnapshot = this.drift;
    const taintAtSnapshot = this.taint;
    try {
      const shot = await this.deps.capture(moving);
      if (!current()) return;
      if ('skipped' in shot) {
        this.deps.onSkipped(shot.skipped, moving);
        return;
      }
      sent = true;
      const result = await this.deps.observe({
        stepId: this.stepId,
        frame: shot.frame,
        memory: this.memory,
        trigger,
        moving,
      });
      if (!current()) return;
      this.failures = 0;
      this.retryAt = 0;
      const nothingNew = trigger !== 'CHANGE' && !result.change && result.phase === this.phase;
      this.repeats = nothingNew ? this.repeats + 1 : 0;
      this.observed = snapshot;
      this.drift = { dx: this.drift.dx - driftAtSnapshot.dx, dy: this.drift.dy - driftAtSnapshot.dy };
      this.taintObserved = taintAtSnapshot;
      this.memory = result.memory;
      this.phase = result.phase;
      this.sceneMatches = null; // the next sample reports whether the picture still matches
      this.deps.onResult(result);
    } catch (error) {
      if (!this.stopped) this.fail(error, current());
    } finally {
      // The gap counts from the answer, so a slow answer is not followed by an instant new look.
      if (sent) this.lastLookAt = this.deps.now();
      this.busy = false;
      if (!this.stopped) this.deps.onBusy(false);
    }
  }

  private fail(error: unknown, current: boolean): void {
    const status = statusOf(error);
    const message = error instanceof Error ? error.message : 'The observation failed.';
    if (status === 429) {
      this.budgetOut = true; // our request budget: no more looks this session
      this.deps.onError('budget', message);
    } else if (status === 401) {
      this.paused.add('auth');
      this.deps.onError('auth', message);
    } else if (status === 409) {
      // Not this step any more, or a check is running: the page reloads the attempt.
      this.deps.onError('conflict', message);
    } else {
      this.failures++;
      this.retryAt = this.deps.now() + backoffMs(this.failures);
      if (current) this.deps.onError('failed', message);
    }
  }
}
