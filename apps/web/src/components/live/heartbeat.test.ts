import type { ObservationResult } from '@guidelens/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextAdvice } from './advice';
import { THUMB_H, THUMB_W } from './change';
import { backoffMs, Heartbeat, SAMPLE_MS, type HeartbeatDeps, type ObserveRequest } from './heartbeat';
import type { LookSettings } from './schedule';

/** Guide 04 H1–H7 on the controller, with fake timers and deferred answers (no camera, no Gemini). */
const SETTINGS: LookSettings = {
  changeShare: 0.005,
  motionLevel: 8,
  motionShare: 0.03,
  stillMs: 1000,
  minGapMs: 2000,
  priorityGapMs: 2000,
  periodicMs: 5000,
  maxPeriodicMs: 20_000,
  movingMs: 0,
  history: false,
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
/** A scene with one part at position k (each k a different state). */
function variant(k: number) {
  const t = scene();
  for (let i = 0; i < t.length; i++) {
    const x = i % THUMB_W;
    const y = Math.floor(i / THUMB_W);
    if (x >= 6 + k * 12 && x < 14 + k * 12 && y >= 15 && y < 35) t[i]! += 90;
  }
  return t;
}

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
  guide: null,
  memory: { stepId, observations: 1, lastState: 'hand', lastCriteria: {}, streak: null },
});

const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

function setup(settings: LookSettings = SETTINGS) {
  let frame: Float32Array = STILL;
  const pending: ReturnType<typeof deferred<ObservationResult>>[] = [];
  const requests: ObserveRequest[] = [];
  let active = 0;
  let peak = 0;
  const deps: HeartbeatDeps = {
    now: () => Date.now(),
    sample: () => frame,
    capture: async () => ({ frame: 'jpeg' }),
    keyframe: async () => `kf@${Date.now()}`,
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
  const hb = new Heartbeat('s1', settings, deps);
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
  it('H1: looks without being asked; the next look waits for the answer, the gap counts from the request', async () => {
    const t = setup();
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    expect(t.requests).toHaveLength(1); // the step's first look comes after the short gap (START)
    t.show(CHANGED);
    await wait(3000);
    expect(t.requests).toHaveLength(1); // one at a time: still waiting for the (slow) answer
    await t.answer(result('s1'));
    await wait(SAMPLE_MS); // the gap (2 s) has already passed since the request: no extra wait
    expect(t.requests.map((r) => r.trigger)).toEqual(['START', 'CHANGE']);
  });

  it('cadence: with a 3 s answer and a 5 s gap, a changing scene is looked at every ~5 s (was gap + answer)', async () => {
    const settings = { ...SETTINGS, minGapMs: 5000, priorityGapMs: 5000, periodicMs: 0, stillMs: 1000 };
    const t = setup(settings);
    const at: number[] = [];
    t.deps.observe = (req) => {
      at.push(Date.now());
      t.requests.push(req);
      return new Promise((res) => setTimeout(() => res(result('s1')), 3000));
    };
    for (let k = 0; k < 24; k++) {
      t.show(variant(k % 4));
      await wait(2500);
    }
    const gaps = at.slice(1).map((v, i) => v - at[i]!);
    expect(gaps.length).toBeGreaterThanOrEqual(10);
    // Gap + one sample; a look that meets a scene change waits for it to settle (stillMs).
    expect([...gaps].sort((a, b) => a - b)[gaps.length >> 1]).toBe(5200);
    for (const g of gaps) expect(g).toBeLessThan(8000); // counted from the answer it was 8.4 s
  });

  it('priority: when an action ends, its result is looked at after the short gap, not the full one', async () => {
    const t = setup({ ...SETTINGS, minGapMs: 5000, priorityGapMs: 2000, periodicMs: 0, stillMs: 1000 });
    await wait(SAMPLE_MS);
    t.hb.lookNow();
    await wait(0);
    await t.answer(result('s1'));
    t.show(CHANGED); // the action: moving at the next sample, then still
    await wait(1600);
    expect(t.requests).toHaveLength(1); // still settling and inside the short gap
    await wait(800);
    expect(t.requests.map((r) => r.trigger)).toEqual(['MANUAL', 'CHANGE']);
    expect(t.peak()).toBe(1);
  });

  it('evidence: keyframes of the action taken while busy go with the next look, oldest first, then are cleared', async () => {
    const t = setup({ ...SETTINGS, history: true });
    await wait(SAMPLE_MS); // baseline at 400
    const t0 = Date.now();
    t.hb.lookNow(); // in flight from 400
    await wait(0);
    t.show(variant(0));
    await wait(SAMPLE_MS); // 800: moving -> keyframe
    t.show(variant(1));
    await wait(2 * SAMPLE_MS); // 1200 moving (too soon for another), 1600 settled -> keyframe
    t.show(variant(2));
    await wait(3 * SAMPLE_MS); // 2000 moving, 2400 settled -> keyframe (same picture as the next look)
    await t.answer(result('s1'));
    await wait(SAMPLE_MS); // 3200: CHANGE look
    expect(t.requests).toHaveLength(2);
    expect(t.requests[0]!.previousFrames).toEqual([]);
    expect(t.requests[1]!.previousFrames).toEqual([
      { frame: `kf@${t0 + 400}`, secondsAgo: 2.4 },
      { frame: `kf@${t0 + 1200}`, secondsAgo: 1.6 },
    ]);
    await t.answer(result('s1'));
    t.hb.lookNow();
    await wait(0);
    expect(t.requests[2]!.previousFrames).toEqual([]); // sent once
  });

  it('evidence: none is kept with history off, or across a step change', async () => {
    const t = setup();
    await wait(SAMPLE_MS);
    t.hb.lookNow();
    t.show(variant(0));
    await wait(4 * SAMPLE_MS);
    await t.answer(result('s1'));
    await wait(SAMPLE_MS);
    expect(t.requests.every((r) => r.previousFrames.length === 0)).toBe(true);

    const u = setup({ ...SETTINGS, history: true });
    await wait(SAMPLE_MS);
    u.hb.lookNow();
    u.show(variant(0));
    await wait(4 * SAMPLE_MS);
    u.hb.setStep('s2');
    await u.answer(result('s1'));
    u.hb.lookNow();
    await wait(0);
    expect(u.requests.at(-1)).toMatchObject({ stepId: 's2', previousFrames: [] });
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

  it('H6: looks go on while a line is spoken (a change is looked at without waiting for it)', async () => {
    const t = setup();
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    await t.answer(result('s1'));
    t.requests.length = 0;
    t.hb.pause('speech');
    t.show(CHANGED);
    await wait(SETTINGS.minGapMs + SETTINGS.stillMs + SAMPLE_MS * 2);
    expect(t.requests.map((r) => r.trigger)).toEqual(['CHANGE']);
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

  it('keeps full and partial cover from confirming a correction during manual watching', async () => {
    const t = setup();
    t.hb.pause('off');
    let advice: ReturnType<typeof nextAdvice> = null;
    t.deps.onResult = (look) => { advice = nextAdvice(advice, look); };

    t.hb.lookNow();
    await wait(0);
    await t.answer({ ...result('s1', 'MISTAKE'), message: 'Move the washer back.' });
    expect(advice).toMatchObject({ title: 'Fix this' });

    t.deps.capture = async () => ({ skipped: 'dark' });
    t.hb.lookNow();
    await wait(0);
    expect(t.deps.onSkipped).toHaveBeenCalledWith('dark', false);
    expect(t.requests).toHaveLength(1);
    expect(advice).toMatchObject({ title: 'Fix this' });

    t.deps.capture = async () => ({ frame: 'partial-cover' });
    t.hb.lookNow();
    await wait(0);
    await t.answer({ ...result('s1', 'UNCERTAIN'), message: 'Show the work area.' });
    expect(t.requests).toHaveLength(2);
    expect(advice).toMatchObject({ title: 'Can’t see it clearly' });
    await wait(20_000);
    expect(t.requests).toHaveLength(2);
    t.hb.stop();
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

const withGuide = (target: string, x: number): ObservationResult => ({
  ...result('s1'),
  guide: { target, box2d: [100, x - 50, 300, x + 50], point: [200, x], motion: 'RAISE', goal: null, certainty: 'POSSIBLE' },
});

describe('heartbeat: timely guidance', () => {
  it('each new step gets its first look after the short gap, without waiting for a change or the timer', async () => {
    const t = setup();
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    await t.answer(result('s1'));
    t.hb.setStep('s2');
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    expect(t.requests.map((r) => [r.stepId, r.trigger])).toEqual([['s1', 'START'], ['s2', 'START']]);
  });

  it("a step's first look does not wait for its instruction to be read out; other pauses still hold it", async () => {
    const t = setup();
    t.hb.pause('speech');
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    expect(t.requests.map((r) => r.trigger)).toEqual(['START']);
    await t.answer(result('s1'));
    t.hb.setStep('s2');
    t.hb.pause('off');
    await wait(SETTINGS.priorityGapMs * 3);
    expect(t.requests).toHaveLength(1);
  });

  it('a new guide gets one quick follow-up look; an agreeing or follow-up answer asks for none', async () => {
    const t = setup({ ...SETTINGS, periodicMs: 0 });
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    await t.answer(withGuide('index finger', 500)); // new guide: follow-up
    await wait(SETTINGS.priorityGapMs + SAMPLE_MS);
    expect(t.requests.map((r) => r.trigger)).toEqual(['START', 'CONFIRM']);
    await t.answer(withGuide('middle finger', 600)); // disagrees, but it answered a follow-up: no chain
    await wait(SETTINGS.minGapMs * 3);
    expect(t.requests).toHaveLength(2);
  });
});
