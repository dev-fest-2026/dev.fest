import type { ObservationPhase, ObserveTrigger } from '@guidelens/shared';

/**
 * When the live heartbeat asks Gemini to look (docs/visual-perception/LIVE-TEST.md). Pure, so it is
 * tested without a camera. Change detection (change.ts) only saves requests; it never decides what
 * the scene shows. Nothing is ignored for long:
 *
 * 1. CHANGE   — the picture really changed since the last look and has settled briefly.
 * 2. CONFIRM  — a mistake was seen once and needs another look before it is said.
 * 3. PERIODIC — nothing was looked at for a while (subtle or gradual changes the detector misses).
 *               While the answers keep repeating, the wait doubles up to a cap; any change resets it.
 * 4. MOVING   — the scene keeps moving (long continuous action): look anyway at a slower pace. Such a
 *               frame never corrects on its own: the API wants one more confirming look, which is
 *               taken after the normal gap (CONFIRM), still or not, so a correction is not held back.
 *
 * 5. START    — the first look of a step (or after the camera opens): its guidance should not wait
 *               for a change or the periodic timer. Taken once the scene is still, after priorityGapMs.
 * 6. CONFIRM   — also when the last answer gave a guide the look before did not agree with: one quick
 *               follow-up (after priorityGapMs) decides whether it is drawn or replaced.
 *
 * All share one gate: at least minGapMs between look requests (counted from when a look is
 * sent, not from its answer), one look at a time, none during a check, and the same request budget
 * (LiveGuide.look and the API enforce those). One exception: when an action has just ended (movement
 * stopped since the last look was sent) and the picture changed, its CHANGE look comes after the
 * shorter priorityGapMs, so the result of an action is not held back by the gap.
 */
export interface LookSettings {
  /** Share of strongly changed pixels (0–1) that counts as a new state. */
  changeShare: number;
  /** Mean grey-level difference (0–255) between two samples, 0.4 s apart, that counts as movement. */
  motionLevel: number;
  /** Share of strongly changed pixels between two samples that counts as local movement (one finger). */
  motionShare: number;
  /** How long the scene must settle before a CHANGE or CONFIRM look. */
  stillMs: number;
  /** Shortest time between the starts of two looks, whatever the reason. */
  minGapMs: number;
  /** Shortest time between two looks when an action has just ended (≤ minGapMs to matter). */
  priorityGapMs: number;
  /** First periodic look after this long without one; 0 = no periodic looks. */
  periodicMs: number;
  /** Longest wait between periodic looks after back-off (never below periodicMs). */
  maxPeriodicMs: number;
  /** While the scene keeps moving, look at most this often; 0 = never look while moving. */
  movingMs: number;
  /** Keep keyframes between looks and send them as earlier frames (evidence.ts). */
  history: boolean;
}

export const DEFAULT_LOOK_SETTINGS: LookSettings = {
  // Measured with the 3×3-tolerant test (change.ts): still pairs on clip 2 had 0–0.5%, actions 0.27–6%.
  changeShare: 0.0025,
  motionLevel: 8,
  // Hand tremor on a still pose reaches ~2.5% (p99 2.2%, clips 1–2); a finger moving is 4–15%.
  motionShare: 0.03,
  stillMs: 1200,
  minGapMs: 5000,
  priorityGapMs: 2000,
  periodicMs: 20_000,
  maxPeriodicMs: 120_000,
  movingMs: 15_000,
  history: true,
};

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

const flag = (value: string | undefined, fallback: boolean) =>
  value === undefined || value === '' ? fallback : !['0', 'false', 'off', 'no'].includes(value.trim().toLowerCase());

/** Settings from NEXT_PUBLIC_OBSERVE_* (read literally so Next.js inlines them), else defaults. */
export function lookSettingsFromEnv(): LookSettings {
  const d = DEFAULT_LOOK_SETTINGS;
  return {
    changeShare: num(process.env.NEXT_PUBLIC_OBSERVE_CHANGE_SHARE, d.changeShare),
    motionLevel: num(process.env.NEXT_PUBLIC_OBSERVE_MOTION_LEVEL, d.motionLevel),
    motionShare: num(process.env.NEXT_PUBLIC_OBSERVE_MOTION_SHARE, d.motionShare),
    stillMs: num(process.env.NEXT_PUBLIC_OBSERVE_STILL_MS, d.stillMs),
    minGapMs: num(process.env.NEXT_PUBLIC_OBSERVE_MIN_GAP_MS, d.minGapMs),
    priorityGapMs: num(process.env.NEXT_PUBLIC_OBSERVE_PRIORITY_GAP_MS, d.priorityGapMs),
    periodicMs: num(process.env.NEXT_PUBLIC_OBSERVE_PERIODIC_MS, d.periodicMs),
    maxPeriodicMs: num(process.env.NEXT_PUBLIC_OBSERVE_MAX_PERIODIC_MS, d.maxPeriodicMs),
    movingMs: num(process.env.NEXT_PUBLIC_OBSERVE_MOVING_MS, d.movingMs),
    history: flag(process.env.NEXT_PUBLIC_OBSERVE_HISTORY, d.history),
  };
}

export interface LookState {
  now: number;
  /** When the last look request was sent (or the camera opened / a check ended). */
  lastLookAt: number;
  /** When movement was last seen between two samples. */
  lastMotionAt: number;
  /** Share of strongly changed pixels since the last look (changedShare). */
  changedShare: number;
  /** A mistake was seen once and is not confirmed yet. */
  mistakePending: boolean;
  /** Looks in a row that brought nothing new (same phase, no action seen). */
  repeats: number;
  /** Phase of the last look on this step. */
  phase: ObservationPhase | undefined;
  /** Movement stopped after the last look was sent: an action has just ended. */
  actionEnded?: boolean;
  /** No look has been taken on this step yet. */
  stepStart?: boolean;
  /** The last answer gave a guide that is not confirmed yet and has had no follow-up. */
  guidePending?: boolean;
}

export type LookDecision = { look: true; trigger: ObserveTrigger; moving: boolean } | { look: false };

/** Wait before the next periodic look: doubles with each repeat, capped. */
export function periodicWait(settings: LookSettings, repeats: number): number {
  const cap = Math.max(settings.maxPeriodicMs, settings.periodicMs);
  return Math.min(cap, settings.periodicMs * 2 ** Math.min(repeats, 10));
}

export function nextLook(state: LookState, settings: LookSettings): LookDecision {
  const sinceLook = state.now - state.lastLookAt;
  const moving = state.now - state.lastMotionAt < settings.stillMs;
  // Guidance for a new step, and the follow-up that confirms a new guide, come after the short gap.
  if (!moving && sinceLook >= settings.priorityGapMs) {
    if (state.stepStart) return { look: true, trigger: 'START', moving };
    if (state.guidePending) return { look: true, trigger: 'CONFIRM', moving };
  }
  if (sinceLook < settings.minGapMs) {
    // An action just ended and left a new picture: look at its result sooner (still one at a time).
    const priority =
      !!state.actionEnded && !moving && state.changedShare > settings.changeShare && sinceLook >= settings.priorityGapMs;
    return priority ? { look: true, trigger: 'CHANGE', moving } : { look: false };
  }
  // A mistake waiting for confirmation is looked at again after the gap, moving or not: the second
  // look decides whether to correct, so it must not wait for the slower moving pace.
  if (state.mistakePending) return { look: true, trigger: 'CONFIRM', moving };

  if (!moving) {
    if (state.changedShare > settings.changeShare) return { look: true, trigger: 'CHANGE', moving };
    // "Looks done" waits for the person to check; a change still triggers a look above.
    if (settings.periodicMs > 0 && state.phase !== 'READY_TO_VERIFY' && sinceLook >= periodicWait(settings, state.repeats))
      return { look: true, trigger: 'PERIODIC', moving };
    return { look: false };
  }
  if (settings.movingMs > 0 && sinceLook >= Math.max(settings.movingMs, settings.minGapMs))
    return { look: true, trigger: 'MOVING', moving };
  return { look: false };
}
