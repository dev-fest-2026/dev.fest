import type { ObservationPhase, ObservationResult, ObserveTrigger, PreviousFrame, StepMemory } from '@guidelens/shared';
import { changedShare, localMotion, motion, tolerantChangedShare, type Thumb } from './change';
import { EvidenceBuffer } from './evidence';
import { agrees } from './guidance/rules';
import { nextLook, type LookSettings } from './schedule';

/**
 * Heartbeat controller (guide 04 §4B, ARCHITECTURE §6.3): samples the camera every SAMPLE_MS, asks
 * schedule.ts whether to look, and sends at most one observation at a time. Plain TypeScript with
 * injected camera and API, so the rules below are tested with fake timers (heartbeat.test.ts):
 *
 * - one look in flight; it is claimed before the first await (H1, H2); the gap counts from when a look
 *   is sent, so a slow answer does not stretch the cadence to gap + answer time;
 * - while a look is in flight or held back, keyframes of the action are kept (evidence.ts) and go
 *   with the next look as earlier frames (whenever the picture shows something new); when an action
 *   ends, its look gets priority (schedule.ts);
 * - pause reasons (a check, speech, a hidden tab, watching off, signed out) stop new looks (H3, H6),
 *   except that speech does not hold back a step's first look;
 * - every step change, check or stop bumps a generation, so a late answer is dropped (H3, H4, H7);
 * - failures back off: 6 s, 12 s, then 15 s between automatic looks; 409 asks the page to resync,
 *   401 pauses, 429 (request budget used up) stops looking (H5).
 */
export const SAMPLE_MS = 400;

/** Wait before the next automatic look after `failures` failed looks in a row (guide §4B). */
export const backoffMs = (failures: number) => Math.min(15_000, 3_000 * 2 ** Math.min(failures, 3));

/** Streak keys of a mistake the server saw but has not confirmed yet (decide.ts). */
const UNCONFIRMED_MISTAKE = /^(KNOWN|PREMATURE|UNEXPECTED|VIOLATED|PART):/;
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
  /** Keyframes since the last look, oldest first (empty when history is off). */
  previousFrames: PreviousFrame[];
}

export interface HeartbeatDeps {
  now: () => number;
  /** A grey thumbnail of the current camera frame (change.ts), or null before the first frame. */
  sample: () => Thumb | null;
  /** A compressed frame for the model, or why the frame is not worth sending. */
  capture: (moving: boolean) => Promise<Capture>;
  /** A small JPEG of the current frame for the evidence buffer, or null; without it no history is kept. */
  keyframe?: () => Promise<string | null>;
  observe: (request: ObserveRequest) => Promise<ObservationResult>;
  onBusy: (busy: boolean) => void;
  onResult: (result: ObservationResult) => void;
  onSkipped: (reason: 'dark' | 'blurry', moving: boolean) => void;
  onError: (kind: HeartbeatError, message: string) => void;
  /** The live picture still matches (true) or no longer matches (false) the last observed frame. */
  onScene: (matches: boolean) => void;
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
  /** When movement last stopped (moving at one sample, still at the next). */
  private settledAt = 0;
  private wasMoving = false;
  private readonly evidence = new EvidenceBuffer();
  private capturing = false;
  private previous: Thumb | null = null;
  /** Thumbnail of the frame the last answer is about (or the step's baseline). */
  private observed: Thumb | null = null;
  private memory: StepMemory | null = null;
  private phase: ObservationPhase | undefined;
  /** Looks in a row that brought nothing new: periodic looks back off while it grows. */
  private repeats = 0;
  private sceneMatches: boolean | null = null;
  /** Looks answered on this step, and the last guide (a new guide gets one quick follow-up look). */
  private looks = 0;
  private lastGuide: ObservationResult['guide'] = null;
  private guidePending = false;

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
    this.looks = 0;
    this.lastGuide = null;
    this.guidePending = false;
    this.observed = this.previous;
    this.evidence.clear(this.previous);
  }

  pause(reason: PauseReason): void {
    if (this.paused.has(reason)) return;
    this.paused.add(reason);
    // An answer that arrives once a check has started is about a picture the check replaces.
    if (reason === 'check') {
      this.generation++;
      this.evidence.clear(this.previous);
    }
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
    const moving =
      !!this.previous &&
      (motion(current, this.previous) > this.settings.motionLevel ||
        localMotion(current, this.previous) > this.settings.motionShare);
    if (moving) this.movedAt = now;
    const settled = this.wasMoving && !moving;
    if (settled) this.settledAt = now;
    this.wasMoving = moving;
    this.previous = current;
    if (!this.observed) {
      this.observed = current; // baseline when the camera opens: no call for the first picture
      this.evidence.clear(current);
    }
    // Plain test first (cheap); only a picture that looks changed gets the sub-pixel-tolerant test.
    const plain = changedShare(this.observed, current);
    const share = plain > this.settings.changeShare ? tolerantChangedShare(this.observed, current) : plain;
    this.reportScene(!moving && share <= this.settings.changeShare);

    // Looks never wait for a line being said: on the Arduino video the step instruction alone held
    // them back 5-11 s per step. What a look finds is queued behind the line, or interrupts it for a
    // correction (LiveGuide). Speech is still tracked as a pause reason for the page's display.
    const paused = [...this.paused].some((r) => r !== 'speech');
    if (this.busy || this.budgetOut || paused || now < this.retryAt) {
      this.keep(now, current);
      return;
    }
    const decision = nextLook(
      {
        now,
        lastLookAt: this.lastLookAt,
        lastMotionAt: this.movedAt,
        changedShare: share,
        mistakePending: needsConfirmation(this.memory),
        repeats: this.repeats,
        phase: this.phase,
        actionEnded: this.settledAt > this.lastLookAt,
        stepStart: this.looks === 0,
        guidePending: this.guidePending,
      },
      this.settings,
    );
    if (decision.look) void this.look(decision.trigger, decision.moving);
    else this.keep(now, current);
  }

  /** Evidence while no look is taken: a keyframe whenever the picture shows something new (evidence.ts). */
  private keep(now: number, current: Thumb): void {
    if (!this.settings.history || !this.deps.keyframe || this.capturing || this.budgetOut) return;
    if ([...this.paused].some((r) => r !== 'speech')) return; // speech: the person may still be working
    if (!this.evidence.wants(now, current, this.settings.changeShare)) return;
    this.capturing = true;
    const generation = this.generation;
    void this.deps
      .keyframe()
      .then((frame) => {
        // A keyframe that finished after a look was sent belongs to before that look: not kept.
        if (frame && generation === this.generation && !this.stopped && now > this.lastLookAt)
          this.evidence.add({ frame, at: now, thumb: current });
      })
      .catch(() => undefined) // evidence is optional: a failed keyframe is simply not kept
      .finally(() => (this.capturing = false));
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
    // The thumbnail of the frame being sent: what the answer (and its boxes) will be about.
    const snapshot = this.deps.sample() ?? this.previous;
    try {
      const shot = await this.deps.capture(moving);
      if (!current()) return;
      if ('skipped' in shot) {
        this.deps.onSkipped(shot.skipped, moving);
        return;
      }
      // The gap counts from the request, so a slow answer does not delay the next look further.
      this.lastLookAt = this.deps.now();
      // Keyframes taken after the last movement show the same still picture as this frame: dropped.
      const previousFrames = this.settings.history
        ? this.evidence.take(this.lastLookAt, snapshot, this.settings.changeShare)
        : (this.evidence.clear(snapshot), []);
      const result = await this.deps.observe({
        stepId: this.stepId,
        frame: shot.frame,
        memory: this.memory,
        trigger,
        moving,
        previousFrames,
      });
      if (!current()) return;
      this.failures = 0;
      this.retryAt = 0;
      const nothingNew = trigger !== 'CHANGE' && !result.change && result.phase === this.phase;
      this.repeats = nothingNew ? this.repeats + 1 : 0;
      this.observed = snapshot;
      this.memory = result.memory;
      this.phase = result.phase;
      this.looks++;
      // One follow-up per new guide: an answer to a follow-up never asks for another.
      this.guidePending = !!result.guide && !agrees(this.lastGuide, result.guide) && trigger !== 'CONFIRM';
      this.lastGuide = result.guide;
      this.sceneMatches = null; // the next sample reports whether the picture still matches
      this.deps.onResult(result);
    } catch (error) {
      if (!this.stopped) this.fail(error, current());
    } finally {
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
