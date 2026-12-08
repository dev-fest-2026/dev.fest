/**
 * EXPERIMENT (docs/visual-perception/EXPERIMENT-MEDIAPIPE.md): extra signals for the live heartbeat.
 * Off by default: NEXT_PUBLIC_PERCEPTION_SIGNALS=pixel keeps today's behaviour; `hands` adds a hand
 * landmark model (handLandmarker.ts), `flow` adds optical flow (flowSignals.ts), `combined` fuses both
 * (combineCues). Each gives schedule.ts one cue: is something moving, and how far the camera moved.
 * Pixel change detection (change.ts) stays the only judge of "new state" in every mode.
 *
 * Pure and general: whole-hand movement and shape change, hands leaving, hands covering the view. No
 * finger counting or finger-specific rule. No hand seen for a while → no cue, so the pixel rules apply.
 */
export type SignalSource = 'pixel' | 'hands' | 'flow' | 'combined';

export interface Point {
  x: number;
  y: number;
}
/** Normalized (0–1) landmarks of each detected hand. */
export type Hands = Point[][];

/** What a signal source tells the heartbeat for one sample (absent: the pixel rules decide). */
export interface SignalCue {
  /** Something moved recently (or the hands just left the view): not a good moment to look. */
  moving: boolean;
  /** A hand covers much of the view: the work behind it cannot be judged. */
  covering: boolean;
  /** Camera movement since the last cue, in thumbnail pixels (change.ts), so drift is not a change. */
  shift?: { dx: number; dy: number };
  /** False when part of `shift` was not measured well (camera moved with no reliable model): the
   * heartbeat then keeps the plain change test until the next look. */
  shiftTrusted?: boolean;
  /** Pixel motion in this sample also counts as moving: the source cannot see the whole scene (flow with
   * too few points, e.g. a hand over a plain surface). */
  withPixels?: boolean;
}

export interface HandSettings {
  /** Mean landmark shift between two samples, as a share of hand size, that counts as movement. */
  motion: number;
  /** How long the hands must hold still before the moment counts as settled. */
  stillMs: number;
  /** After the hands leave the view, wait this long (motion blur) before it counts as settled. */
  leaveMs: number;
  /** Without a hand for this long, give no cue (the pixel rules decide again). */
  forgetMs: number;
  /** Share of the view a hand box must cover to skip a look; 0 = never skip (default). */
  coverShare: number;
}

export const DEFAULT_HAND_SETTINGS: HandSettings = {
  motion: 0.04,
  stillMs: 600,
  leaveMs: 400,
  forgetMs: 10_000,
  coverShare: 0,
};

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

/** NEXT_PUBLIC_PERCEPTION_SIGNALS (read literally so Next.js inlines it): `hands`, `flow`, else `pixel`. */
export function signalSourceFromEnv(): SignalSource {
  const value = process.env.NEXT_PUBLIC_PERCEPTION_SIGNALS;
  return value === 'hands' || value === 'flow' || value === 'combined' ? value : 'pixel';
}

export function handSettingsFromEnv(): HandSettings {
  const d = DEFAULT_HAND_SETTINGS;
  return {
    ...d,
    motion: num(process.env.NEXT_PUBLIC_HANDS_MOTION, d.motion),
    stillMs: num(process.env.NEXT_PUBLIC_HANDS_STILL_MS, d.stillMs),
    coverShare: num(process.env.NEXT_PUBLIC_HANDS_COVER_SHARE, d.coverShare),
  };
}

function box(hand: Point[]) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of hand) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size: Math.hypot(x1 - x0, y1 - y0) || 1e-3 };
}

/** Largest mean landmark shift of any hand, as a share of its size (hands matched by nearest centre). */
export function handShift(before: Hands, after: Hands): number {
  const prev = before.map(box);
  let worst = 0;
  for (const hand of after) {
    const b = box(hand);
    let match = 0;
    for (let i = 1; i < prev.length; i++)
      if (Math.hypot(prev[i]!.cx - b.cx, prev[i]!.cy - b.cy) < Math.hypot(prev[match]!.cx - b.cx, prev[match]!.cy - b.cy))
        match = i;
    const old = before[match]!;
    let sum = 0;
    for (let k = 0; k < hand.length; k++) sum += Math.hypot(hand[k]!.x - (old[k]?.x ?? 0), hand[k]!.y - (old[k]?.y ?? 0));
    worst = Math.max(worst, sum / hand.length / prev[match]!.size);
  }
  return worst;
}

/** Share of the view covered by the hand boxes (clipped to the frame, overlaps counted once). */
export function coverage(hands: Hands): number {
  const boxes = hands.map(box);
  const area = (b: { x0: number; y0: number; x1: number; y1: number }) =>
    Math.max(0, Math.min(1, b.x1) - Math.max(0, b.x0)) * Math.max(0, Math.min(1, b.y1) - Math.max(0, b.y0));
  let total = boxes.reduce((s, b) => s + area(b), 0);
  if (boxes.length === 2) {
    const [a, b] = boxes as [ReturnType<typeof box>, ReturnType<typeof box>];
    total -= area({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
  }
  return total;
}

/** Turns one hand detection per sample into a cue; undefined = no hand lately, use the pixel rules. */
export class HandTracker {
  private previous: Hands | null = null;
  private movedAt = -Infinity;
  private seenAt = -Infinity;

  constructor(private readonly settings: HandSettings = DEFAULT_HAND_SETTINGS) {}

  update(hands: Hands, now: number): SignalCue | undefined {
    const s = this.settings;
    if (hands.length > 0) {
      const prev = this.previous;
      // A hand appearing, or the number of hands changing, is movement too.
      if (!prev || prev.length !== hands.length || handShift(prev, hands) > s.motion) this.movedAt = now;
      this.previous = hands;
      this.seenAt = now;
      return { moving: now - this.movedAt < s.stillMs, covering: s.coverShare > 0 && coverage(hands) > s.coverShare };
    }
    if (this.previous) this.movedAt = now; // the hands just left: the action is probably over
    this.previous = null;
    if (now - this.seenAt > s.forgetMs) return undefined;
    return { moving: now - this.movedAt < s.leaveMs, covering: false };
  }
}

/**
 * `combined` mode: one cue from flow and hands, so the single gate in schedule.ts sees one answer and no
 * trigger is added. Each source contributes what only it knows:
 * - moving: either source (flow sees objects and the camera, hands see hands over plain surfaces), so a
 *   look waits until everything is still;
 * - shift: flow only (camera drift); covering: hands only;
 * - pixel motion as a fallback only when flow is weak and no hand is tracked.
 * No cue from either → undefined, the pixel rules decide.
 */
export function combineCues(flow: SignalCue | undefined, hands: SignalCue | undefined): SignalCue | undefined {
  if (!flow && !hands) return undefined;
  return {
    moving: !!flow?.moving || !!hands?.moving,
    covering: !!hands?.covering,
    ...(flow?.shift ? { shift: flow.shift } : {}),
    withPixels: !hands && (flow?.withPixels ?? true),
  };
}
