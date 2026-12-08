import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_LOOK_SETTINGS, nextLook, type LookState } from './schedule';
import {
  combineCues,
  coverage,
  DEFAULT_HAND_SETTINGS,
  handShift,
  HandTracker,
  signalSourceFromEnv,
  type Hands,
  type Point,
} from './signals';

/** A mocked hand: 21 landmarks on a 0.2 × 0.2 grid, placed at (x, y). */
const hand = (x: number, y: number, size = 0.2): Point[] =>
  Array.from({ length: 21 }, (_, k) => ({ x: x + ((k % 5) / 4) * size, y: y + (Math.floor(k / 5) / 4) * size }));
const S = DEFAULT_HAND_SETTINGS;
const STEP = 400;

/** Feeds one detection per 400 ms sample and returns the cues. */
function run(frames: Hands[], settings = S) {
  const tracker = new HandTracker(settings);
  return frames.map((f, i) => tracker.update(f, i * STEP));
}

describe('hand signals (experiment)', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is off unless the flag says hands', () => {
    expect(signalSourceFromEnv()).toBe('pixel');
    vi.stubEnv('NEXT_PUBLIC_PERCEPTION_SIGNALS', 'hands');
    expect(signalSourceFromEnv()).toBe('hands');
    vi.stubEnv('NEXT_PUBLIC_PERCEPTION_SIGNALS', 'flow');
    expect(signalSourceFromEnv()).toBe('flow');
    vi.stubEnv('NEXT_PUBLIC_PERCEPTION_SIGNALS', 'combined');
    expect(signalSourceFromEnv()).toBe('combined');
    vi.stubEnv('NEXT_PUBLIC_PERCEPTION_SIGNALS', 'opencv');
    expect(signalSourceFromEnv()).toBe('pixel');
  });

  it('measures movement relative to hand size and matches hands by position', () => {
    expect(handShift([hand(0.3, 0.3)], [hand(0.3, 0.3)])).toBe(0);
    expect(handShift([hand(0.3, 0.3)], [hand(0.31, 0.3)])).toBeCloseTo(0.01 / Math.hypot(0.2, 0.2));
    // Two still hands listed in the other order are not movement.
    expect(handShift([hand(0.1, 0.1), hand(0.6, 0.6)], [hand(0.6, 0.6), hand(0.1, 0.1)])).toBe(0);
  });

  it('gives no cue before any hand is seen, so the pixel rules decide', () => {
    expect(run([[], [], []])).toEqual([undefined, undefined, undefined]);
  });

  it('a hand counts as settled once it holds still for stillMs', () => {
    const still = hand(0.3, 0.3);
    const cues = run([[still], [still], [still]]);
    expect(cues.map((c) => c?.moving)).toEqual([true, true, false]); // appeared at 0, settled from 800 ms
  });

  it('a moving hand is moving even when few pixels change (small motion)', () => {
    const cues = run([[hand(0.3, 0.3)], [hand(0.3, 0.3)], [hand(0.3, 0.3)], [hand(0.33, 0.3)], [hand(0.36, 0.3)]]);
    expect(cues.map((c) => c?.moving)).toEqual([true, true, false, true, true]);
  });

  it('hands leaving the view settle after leaveMs, and the cue ends after forgetMs', () => {
    const tracker = new HandTracker(S);
    tracker.update([hand(0.3, 0.3)], 0);
    tracker.update([hand(0.3, 0.3)], 1000);
    expect(tracker.update([], 1400)).toEqual({ moving: true, covering: false });
    expect(tracker.update([], 1800)).toEqual({ moving: false, covering: false });
    expect(tracker.update([], 1000 + S.forgetMs + 1)).toBeUndefined();
  });

  it('reports covering only when enabled and the hands cover enough of the view', () => {
    expect(coverage([hand(0, 0, 0.5)])).toBeCloseTo(0.25);
    expect(coverage([hand(0, 0, 0.5), hand(0, 0, 0.5)])).toBeCloseTo(0.25); // overlap counted once
    const big = hand(0.1, 0.1, 0.7);
    expect(run([[big]])[0]?.covering).toBe(false); // off by default
    expect(run([[big]], { ...S, coverShare: 0.35 })[0]?.covering).toBe(true);
    expect(run([[hand(0.3, 0.3)]], { ...S, coverShare: 0.35 })[0]?.covering).toBe(false);
  });
});

describe('combined cue (flow + hands)', () => {
  const flow = (moving: boolean, withPixels = false) => ({ moving, covering: false, shift: { dx: 1, dy: 0 }, withPixels });
  const hands = (moving: boolean, covering = false) => ({ moving, covering });

  it('no cue from either source leaves the pixel rules in charge', () => {
    expect(combineCues(undefined, undefined)).toBeUndefined();
  });

  it('moving if either source sees movement; still only when both are', () => {
    expect(combineCues(flow(true), hands(false))!.moving).toBe(true);
    expect(combineCues(flow(false), hands(true))!.moving).toBe(true);
    expect(combineCues(flow(false), hands(false))!.moving).toBe(false);
  });

  it('camera drift comes from flow only, covering from hands only', () => {
    expect(combineCues(flow(false), hands(false, true))).toMatchObject({ shift: { dx: 1, dy: 0 }, covering: true });
    expect(combineCues(undefined, hands(false)))!.not.toHaveProperty('shift');
  });

  it('pixel motion is a fallback only when flow is weak and no hand is tracked', () => {
    expect(combineCues(flow(false, true), undefined)!.withPixels).toBe(true);
    expect(combineCues(flow(false, false), undefined)!.withPixels).toBe(false);
    expect(combineCues(flow(false, true), hands(false))!.withPixels).toBe(false);
    expect(combineCues(undefined, hands(false))!.withPixels).toBe(false);
  });
});

describe('nextLook with a hand cue', () => {
  const T = 1_000_000;
  const state = (over: Partial<LookState>): LookState => ({
    now: T,
    lastLookAt: T - 10_000,
    lastMotionAt: T - 10_000,
    changedShare: 0.02,
    mistakePending: false,
    repeats: 0,
    phase: 'IN_PROGRESS',
    ...over,
  });
  const decide = (over: Partial<LookState>) => {
    const d = nextLook(state(over), DEFAULT_LOOK_SETTINGS);
    return d.look ? d.trigger : 'wait';
  };

  it('without a cue nothing changes (pixel mode)', () => {
    expect(decide({ lastMotionAt: T - 500 })).toBe('wait'); // pixels still settling
    expect(decide({})).toBe('CHANGE');
  });

  it('still hands settle the moment sooner than the pixel wait; moving hands hold it back', () => {
    expect(decide({ lastMotionAt: T - 500, cue: { moving: false, covering: false } })).toBe('CHANGE');
    expect(decide({ cue: { moving: true, covering: false } })).toBe('wait');
  });

  it('a hand covering the view holds back every look but CONFIRM', () => {
    expect(decide({ cue: { moving: false, covering: true } })).toBe('wait');
    expect(decide({ mistakePending: true, cue: { moving: false, covering: true } })).toBe('CONFIRM');
  });
});
