import type { ObservationResult } from '@guidelens/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { THUMB_H, THUMB_W } from './change';
import { backoffMs, Heartbeat, SAMPLE_MS, type HeartbeatDeps, type ObserveRequest } from './heartbeat';
import type { LookSettings } from './schedule';

/** Guide 04 H1–H7 on the controller, with fake timers and deferred answers (no camera, no Gemini). */
const SETTINGS: LookSettings = {
  changeShare: 0.005,
  motionLevel: 8,
  stillMs: 1000,
  minGapMs: 2000,
  periodicMs: 5000,
  maxPeriodicMs: 20_000,
  movingMs: 0,
};

function scene(withPart = false) {
  const t = new Float32Array(THUMB_W * THUMB_H);
  for (let i = 0; i < t.length; i++) {
    const x = i % THUMB_W;
    const y = Math.floor(i / THUMB_W);
    t[i] = ((x * 7 + y * 13) % 120) + (withPart && x >= 20 && x < 40 && y >= 15 && y < 35 ? 90 : 0);
  }
  return t;
}
const STILL = scene();
const CHANGED = scene(true);

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const result = (stepId: string, phase: ObservationResult['phase'] = 'IN_PROGRESS'): ObservationResult => ({
  stepId,
  phase,
  message: null,
  highlights: [],
  mistake: null,
  observedState: 'hand',
  change: null,
  memory: { stepId, observations: 1, lastState: 'hand', lastCriteria: {}, streak: null },
});

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

function setup() {
  let frame: Float32Array = STILL;
  const pending: ReturnType<typeof deferred<ObservationResult>>[] = [];
  const requests: ObserveRequest[] = [];
  let active = 0;
  let peak = 0;
  const deps: HeartbeatDeps = {
    now: () => Date.now(),
    sample: () => frame,
    capture: async () => ({ frame: 'jpeg' }),
    observe: (req) => {
      requests.push(req);
      active++;
      peak = Math.max(peak, active);
      const d = deferred<ObservationResult>();
      pending.push(d);
      return d.promise.finally(() => active--);
    },
    onBusy: vi.fn(),
    onResult: vi.fn(),
    onSkipped: vi.fn(),
    onError: vi.fn(),
    onScene: vi.fn(),
  };
  const hb = new Heartbeat('s1', SETTINGS, deps);
  hb.start();
  return {
    hb,
    deps,
    requests,
    pending,
    peak: () => peak,
    show: (f: Float32Array) => (frame = f),
    /** Answers the oldest open request. */
    answer: async (value: ObservationResult | Error) => {
      const d = pending.shift()!;
      if (value instanceof Error) d.reject(value);
      else d.resolve(value);
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('heartbeat controller', () => {
  it('H1: looks without being asked, and the next look waits for the answer plus the gap', async () => {
    const t = setup();
    await wait(SETTINGS.periodicMs + SAMPLE_MS);
    expect(t.requests).toHaveLength(1); // periodic look on a still scene
    t.show(CHANGED);
    await wait(1000);
    expect(t.requests).toHaveLength(1); // still waiting for the answer
    await t.answer(result('s1'));
    await wait(SETTINGS.minGapMs - SAMPLE_MS);
    expect(t.requests).toHaveLength(1);
    await wait(2 * SAMPLE_MS);
    expect(t.requests.map((r) => r.trigger)).toEqual(['PERIODIC', 'CHANGE']);
  });

  it('H2: a 6 s answer never overlaps another look, manual or automatic', async () => {
    const t = setup();
    await wait(SAMPLE_MS); // baseline: the still scene
    t.hb.lookNow();
    await wait(0);
    t.show(CHANGED);
    t.hb.lookNow();
    await wait(6000);
    expect(t.requests).toHaveLength(1);
    await t.answer(result('s1'));
    await wait(SETTINGS.minGapMs + SAMPLE_MS);
    expect(t.requests).toHaveLength(2);
    expect(t.peak()).toBe(1);
  });

  it('H3: a check pauses looking, drops the answer in flight and restarts the gap afterwards', async () => {
    const t = setup();
    await wait(SAMPLE_MS); // baseline: the still scene
    t.hb.lookNow();
    await wait(0);
    t.hb.pause('check');
    t.show(CHANGED);
    await t.answer(result('s1'));
    expect(t.deps.onResult).not.toHaveBeenCalled();
    t.hb.lookNow(); // blocked during a check
    await wait(10_000);
    expect(t.requests).toHaveLength(1);
    t.hb.resume('check');
    await wait(SETTINGS.minGapMs - SAMPLE_MS);
    expect(t.requests).toHaveLength(1);
    await wait(2 * SAMPLE_MS);
    expect(t.requests).toHaveLength(2);
  });

  it('H4: an answer for the old step is dropped and the new step starts with no memory', async () => {
    const t = setup();
    t.hb.lookNow();
    await wait(0);
    await t.answer(result('s1'));
    expect(t.deps.onResult).toHaveBeenCalledTimes(1);
    await wait(SETTINGS.minGapMs);
    t.hb.lookNow();
    await wait(0);
    expect(t.requests[1]!.memory?.stepId).toBe('s1');
    t.hb.setStep('s2');
    await t.answer(result('s1'));
    expect(t.deps.onResult).toHaveBeenCalledTimes(1);
    t.hb.lookNow();
    await wait(0);
    expect(t.requests[2]).toMatchObject({ stepId: 's2', memory: null });
  });

  it('H5: failures back off (6 s, 12 s, 15 s) and a success resets it', async () => {
    expect([1, 2, 3, 4].map(backoffMs)).toEqual([6000, 12_000, 15_000, 15_000]);
    const t = setup();
    await wait(SAMPLE_MS); // baseline: the still scene
    t.show(CHANGED);
    await wait(SETTINGS.minGapMs + SAMPLE_MS);
    expect(t.requests).toHaveLength(1);
    await t.answer(httpError(503));
    expect(t.deps.onError).toHaveBeenLastCalledWith('failed', 'HTTP 503');
    await wait(backoffMs(1) - SAMPLE_MS);
    expect(t.requests).toHaveLength(1);
    await wait(2 * SAMPLE_MS);
    expect(t.requests).toHaveLength(2);
    await t.answer(httpError(502));
    await wait(backoffMs(2) - SAMPLE_MS);
    expect(t.requests).toHaveLength(2);
    await wait(2 * SAMPLE_MS);
    expect(t.requests).toHaveLength(3);
    await t.answer(result('s1'));
    t.show(STILL);
    await wait(SETTINGS.minGapMs + SAMPLE_MS);
    expect(t.requests).toHaveLength(4); // back to the normal gap
  });

  it('H5: 409 asks for a resync, 401 pauses, 429 stops every look', async () => {
    const t = setup();
    t.hb.lookNow();
    await wait(0);
    await t.answer(httpError(409));
    expect(t.deps.onError).toHaveBeenLastCalledWith('conflict', 'HTTP 409');
    t.hb.lookNow();
    await wait(0);
    await t.answer(httpError(401));
    expect(t.deps.onError).toHaveBeenLastCalledWith('auth', 'HTTP 401');
    t.hb.lookNow();
    t.show(CHANGED);
    await wait(30_000);
    expect(t.requests).toHaveLength(2);

    const u = setup();
    u.hb.lookNow();
    await wait(0);
    await u.answer(httpError(429));
    expect(u.deps.onError).toHaveBeenLastCalledWith('budget', 'HTTP 429');
    u.hb.lookNow();
    u.show(CHANGED);
    await wait(30_000);
    expect(u.requests).toHaveLength(1);
  });

  it('H6: no automatic look while speech plays; looking resumes after it', async () => {
    const t = setup();
    t.hb.pause('speech');
    t.show(CHANGED);
    await wait(10_000);
    expect(t.requests).toHaveLength(0);
    t.hb.resume('speech');
    await wait(SAMPLE_MS);
    expect(t.requests).toHaveLength(1);
  });

  it('H7: after stop nothing is sampled, sent or reported, even a late answer', async () => {
    const t = setup();
    t.hb.lookNow();
    await wait(0);
    vi.mocked(t.deps.onBusy).mockClear();
    t.hb.stop();
    await t.answer(result('s1'));
    t.show(CHANGED);
    t.hb.lookNow();
    await wait(30_000);
    expect(t.requests).toHaveLength(1);
    expect(t.deps.onResult).not.toHaveBeenCalled();
    expect(t.deps.onBusy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports when the live picture stops and starts matching the observed frame', async () => {
    const t = setup();
    await wait(SAMPLE_MS);
    expect(t.deps.onScene).toHaveBeenLastCalledWith(true);
    t.show(CHANGED);
    await wait(SAMPLE_MS);
    expect(t.deps.onScene).toHaveBeenLastCalledWith(false);
    t.show(STILL);
    await wait(2 * SAMPLE_MS);
    expect(t.deps.onScene).toHaveBeenLastCalledWith(true);
  });

  it('EXPERIMENT: a signal cue is read every sample; movement holds back a CHANGE look', async () => {
    const t = setup();
    let moving = true;
    t.deps.signals = vi.fn(() => ({ moving, covering: false }));
    await wait(SAMPLE_MS); // baseline
    t.show(CHANGED);
    await wait(SETTINGS.minGapMs + 4 * SAMPLE_MS);
    expect(t.requests).toHaveLength(0); // pixels settled, hands still moving
    moving = false;
    await wait(SAMPLE_MS);
    expect(t.requests.map((r) => r.trigger)).toEqual(['CHANGE']);
    const calls = vi.mocked(t.deps.signals!).mock.calls.length;
    await wait(2 * SAMPLE_MS); // a look is in flight: tracking goes on
    expect(vi.mocked(t.deps.signals!).mock.calls.length).toBe(calls + 2);
  });

  it('EXPERIMENT: a view moved by a known camera drift is not a change; boxes still hide', async () => {
    const t = setup();
    t.deps.signals = vi.fn(() => ({ moving: false, covering: false }));
    await wait(SAMPLE_MS); // baseline
    const shifted = new Float32Array(THUMB_W * THUMB_H);
    for (let y = 0; y < THUMB_H; y++)
      for (let x = 0; x < THUMB_W; x++) shifted[y * THUMB_W + x] = STILL[y * THUMB_W + Math.max(0, x - 6)]!;
    t.deps.signals = vi.fn().mockReturnValueOnce({ moving: false, covering: false, shift: { dx: 6, dy: 0 } }).mockReturnValue({ moving: false, covering: false });
    t.show(shifted);
    await wait(SETTINGS.minGapMs + 2 * SAMPLE_MS);
    expect(t.requests.filter((r) => r.trigger === 'CHANGE')).toHaveLength(0);
    expect(t.deps.onScene).toHaveBeenLastCalledWith(false);
  });

  describe('EXPERIMENT: comparison while flow measured the camera (shiftTrusted)', () => {
    // Parallax-like view: the top half moved by 1 px, the bottom half did not. No single shift explains it.
    const parallax = new Float32Array(THUMB_W * THUMB_H);
    for (let y = 0; y < THUMB_H; y++)
      for (let x = 0; x < THUMB_W; x++) parallax[y * THUMB_W + x] = STILL[y * THUMB_W + (y < THUMB_H / 2 ? Math.max(0, x - 1) : x)]!;
    const looksAfter = async (frame: Float32Array, shiftTrusted: boolean) => {
      const t = setup();
      t.deps.signals = vi.fn(() => ({ moving: false, covering: false, shift: { dx: 0, dy: 0 }, shiftTrusted }));
      await wait(SAMPLE_MS); // baseline
      t.show(frame);
      await wait(SETTINGS.minGapMs + 2 * SAMPLE_MS);
      return t.requests.filter((r) => r.trigger === 'CHANGE').length;
    };

    it('a view off by a pixel in places is not a change while the drift is trusted', async () => {
      expect(await looksAfter(parallax, true)).toBe(0);
    });

    it('falls back to the plain test when the drift was not measured well', async () => {
      expect(await looksAfter(parallax, false)).toBe(1);
    });

    it('a real change still counts while the drift is trusted', async () => {
      expect(await looksAfter(CHANGED, true)).toBe(1);
    });
  });

  it('EXPERIMENT: with withPixels, pixel motion counts as moving even when the cue says still', async () => {
    const t = setup();
    t.deps.signals = vi.fn(() => ({ moving: false, covering: false, withPixels: true }));
    await wait(SAMPLE_MS); // baseline
    // Alternate two frames that differ strongly: pixels keep moving, the cue never does.
    let flip = false;
    const timer = setInterval(() => t.show((flip = !flip) ? CHANGED : STILL), SAMPLE_MS);
    await wait(SETTINGS.minGapMs + 4 * SAMPLE_MS);
    clearInterval(timer);
    expect(t.requests.filter((r) => r.trigger === 'CHANGE')).toHaveLength(0);
  });

  it('a frame not worth sending costs no request', async () => {
    const t = setup();
    t.deps.capture = async () => ({ skipped: 'blurry' });
    t.hb.lookNow();
    await wait(0);
    expect(t.requests).toHaveLength(0);
    expect(t.deps.onSkipped).toHaveBeenCalledWith('blurry', false);
  });
});
