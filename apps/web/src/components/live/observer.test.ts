import { describe, expect, it, vi } from 'vitest';
import type { ObservationResult } from '@guidelens/shared';
import { createObserve, liveSettingsFromEnv, lookSettingsFor, type LiveSettings } from './observer';
import { DEFAULT_LOOK_SETTINGS } from './schedule';

const STEP = '00000000-0000-4000-8000-000000000001';
const result = (phase: ObservationResult['phase'], tag: string): ObservationResult => ({
  stepId: STEP,
  phase,
  message: null,
  highlights: [],
  mistake: null,
  observedState: tag,
  change: null,
  guide: null,
  memory: { stepId: STEP, observations: 1, lastState: tag, lastCriteria: { c1: 'NOT_YET' }, streak: null },
});
const request = { stepId: STEP, frame: 'F', memory: null, trigger: 'CHANGE' as const, moving: false, previousFrames: [] };

function make(mode: LiveSettings['mode'], over: Partial<LiveSettings> = {}) {
  const settings = { ...liveSettingsFromEnv(), mode, settleMs: 1000, crossCheckMs: 0, ...over };
  const deps = {
    settings,
    now: vi.fn(() => 0),
    sleep: vi.fn(async () => {}),
    observeApi: vi.fn(async () => result('IN_PROGRESS', 'heartbeat')),
    reportApi: vi.fn(async () => result('MISTAKE', 'live')),
    contextApi: vi.fn(async () => ({ stepId: STEP, text: 'STEP …' })),
    session: {
      start: vi.fn(async () => {}),
      restart: vi.fn(),
      setContext: vi.fn(async () => {}),
      sendFrame: vi.fn(() => true),
      report: vi.fn(async () => ({ args: { a: 1 }, latencyMs: 1000, framesSent: 1, totalTokens: 50 })),
    },
    log: vi.fn(),
  };
  return { observe: createObserve(deps), deps };
}

describe('observer modes', () => {
  it('heartbeat mode only uses /observe', async () => {
    const { observe, deps } = make('heartbeat');
    expect((await observe(request)).observedState).toBe('heartbeat');
    expect(deps.session.report).not.toHaveBeenCalled();
  });

  it('live mode: step context once, frame, report → /live/report', async () => {
    const { observe, deps } = make('live');
    expect((await observe(request)).observedState).toBe('live');
    await observe(request);
    expect(deps.contextApi).toHaveBeenCalledTimes(1);
    expect(deps.session.sendFrame).toHaveBeenCalledWith('F');
    // frame, settle, the same frame again, then the report (a lone frame was often not seen)
    expect(deps.sleep).toHaveBeenCalledWith(deps.settings.settleMs);
    expect(deps.session.sendFrame).toHaveBeenCalledTimes(4);
    expect(deps.reportApi).toHaveBeenCalledWith(expect.objectContaining({ mode: 'live', latencyMs: 1000, report: { a: 1 } }));
    expect(deps.observeApi).not.toHaveBeenCalled();
  });

  it('reopens a dropped session and sends the frame before asking for a report', async () => {
    const { observe, deps } = make('live', { settleMs: 0 });
    deps.session.sendFrame.mockReturnValueOnce(false);
    await observe(request);
    expect(deps.session.start).toHaveBeenCalled();
    expect(deps.session.sendFrame).toHaveBeenCalledTimes(2);
  });

  it('shadow mode: guidance comes from /observe only; Live is posted with the pair', async () => {
    const { observe, deps } = make('shadow');
    const r = await observe(request);
    expect(r.observedState).toBe('heartbeat'); // the Live MISTAKE never reaches the page
    await vi.waitFor(() => expect(deps.reportApi).toHaveBeenCalled());
    expect(deps.reportApi).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'shadow', shadowOf: expect.objectContaining({ phase: 'IN_PROGRESS' }) }),
    );
  });

  it('shadow mode asks Live while /observe is still running, and posts even if it fails', async () => {
    const { observe, deps } = make('shadow');
    let fail!: (e: Error) => void;
    deps.observeApi.mockImplementation(() => new Promise((_, reject) => (fail = reject)));
    const look = observe(request);
    await vi.waitFor(() => expect(deps.session.report).toHaveBeenCalled());
    expect(deps.reportApi).not.toHaveBeenCalled();
    fail(new Error('observe down'));
    await expect(look).rejects.toThrow('observe down');
    await vi.waitFor(() => expect(deps.reportApi).toHaveBeenCalledWith(expect.objectContaining({ shadowOf: null })));
  });

  it('a Live failure in shadow mode never fails the look', async () => {
    const { observe, deps } = make('shadow');
    deps.session.report.mockRejectedValue(new Error('down'));
    await expect(observe(request)).resolves.toMatchObject({ observedState: 'heartbeat' });
    await vi.waitFor(() => expect(observe.stats.liveFailures).toBe(1));
  });

  it('a report that arrives too late is dropped and the look is answered by /observe', async () => {
    const { observe, deps } = make('live', { maxAgeMs: 500, fallbackAfter: 9 });
    expect((await observe(request)).observedState).toBe('heartbeat');
    expect(deps.reportApi).not.toHaveBeenCalled();
    expect(observe.stats.dropped).toBe(1);
    expect(observe.stats.fallbackLooks).toBe(1);
  });

  it('/observe gets the evidence frames, in every mode', async () => {
    const previousFrames = [{ frame: 'K'.repeat(100), secondsAgo: 2 }];
    for (const mode of ['heartbeat', 'shadow'] as const) {
      const { observe, deps } = make(mode);
      await observe({ ...request, previousFrames });
      expect(deps.observeApi).toHaveBeenCalledWith(expect.objectContaining({ previousFrames }));
    }
  });

  it('UNCERTAIN from Live is an answer, not a failure: no fallback', async () => {
    const { observe, deps } = make('live', { fallbackAfter: 1 });
    deps.reportApi.mockResolvedValue(result('UNCERTAIN', 'live'));
    expect((await observe(request)).phase).toBe('UNCERTAIN');
    expect(deps.observeApi).not.toHaveBeenCalled();
  });

  it('never posts a report for a step the attempt already left', async () => {
    const { observe, deps } = make('live');
    deps.contextApi.mockResolvedValue({ stepId: 'other', text: '' });
    await expect(observe(request)).rejects.toMatchObject({ status: 409 });
    expect(deps.session.report).not.toHaveBeenCalled();
  });

  it('Live down: each look answered by /observe; after repeated failures /observe alone, then Live again', async () => {
    const { observe, deps } = make('live', { fallbackAfter: 2, fallbackMs: 60_000 });
    deps.session.report.mockRejectedValue(new Error('down'));
    expect((await observe(request)).observedState).toBe('heartbeat');
    expect(observe.stats.fellBack).toBe(false);
    expect((await observe(request)).observedState).toBe('heartbeat');
    expect(observe.stats.fellBack).toBe(true);
    await observe(request);
    expect(deps.session.report).toHaveBeenCalledTimes(2); // paused: Live not asked
    deps.now.mockReturnValue(61_000);
    deps.session.report.mockResolvedValue({ args: { a: 1 }, latencyMs: 1000, framesSent: 1, totalTokens: 50 });
    expect((await observe(request)).observedState).toBe('live');
    expect(observe.stats.fellBack).toBe(false);
  });

  it('API errors (409, 401…) go to the heartbeat, not the fallback', async () => {
    const { observe, deps } = make('live', { fallbackAfter: 1 });
    deps.reportApi.mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
    await expect(observe(request)).rejects.toMatchObject({ status: 409 });
    expect(observe.stats.fellBack).toBe(false);
  });
});

describe('fresh sessions (sticky-state fix)', () => {
  const STEP2 = '00000000-0000-4000-8000-000000000002';
  it('attempt scope keeps one session across steps', async () => {
    const { observe, deps } = make('live', { sessionScope: 'attempt' });
    await observe(request);
    deps.contextApi.mockResolvedValue({ stepId: STEP2, text: 'STEP 2' });
    await observe({ ...request, stepId: STEP2 });
    expect(deps.session.restart).not.toHaveBeenCalled();
    expect(deps.session.setContext).toHaveBeenLastCalledWith('STEP 2');
  });
  it('step scope opens a fresh session for a new step', async () => {
    const { observe, deps } = make('live', { sessionScope: 'step' });
    await observe(request);
    expect(deps.session.restart).not.toHaveBeenCalled(); // the first step uses the first session
    deps.contextApi.mockResolvedValue({ stepId: STEP2, text: 'STEP 2' });
    await observe({ ...request, stepId: STEP2 });
    expect(deps.session.restart).toHaveBeenCalledTimes(1);
  });
  it('rotation reopens a long-running session without handing over the last observation', async () => {
    const { observe, deps } = make('live', { rotateMs: 60_000 });
    await observe(request);
    deps.now.mockReturnValue(30_000);
    await observe(request);
    expect(deps.session.restart).not.toHaveBeenCalled();
    deps.now.mockReturnValue(61_000);
    const memory = { stepId: STEP, observations: 3, lastState: 'two fingers up', lastCriteria: { c1: 'SATISFIED' as const }, streak: null };
    await observe({ ...request, memory });
    expect(deps.session.restart).toHaveBeenCalledTimes(1);
    // Evidence first: the new session reports what it sees, never an earlier description.
    expect(deps.session.setContext).toHaveBeenLastCalledWith(expect.not.stringContaining('two fingers up'));
  });
});

describe('Flash Lite confirmation (live mode)', () => {
  const memory = (key: string, confirmed = false) => ({
    stepId: STEP, observations: 1, lastState: '', lastCriteria: {}, streak: { key, count: 1, confirmed },
  });
  it('a mistake or "looks done" seen once is confirmed by /observe; a guide stays with Live', async () => {
    const { observe, deps } = make('live');
    expect((await observe({ ...request, memory: memory('PART:index finger') })).observedState).toBe('heartbeat');
    expect((await observe({ ...request, memory: memory('READY') })).observedState).toBe('heartbeat');
    expect((await observe({ ...request, memory: memory('READY', true) })).observedState).toBe('live');
    expect((await observe({ ...request, memory: memory('UNSEEN') })).observedState).toBe('live');
    expect(observe.stats.checkLooks).toBe(2);
    expect(deps.session.report).toHaveBeenCalledTimes(2);
  });
  it('each pending streak is checked by /observe once; if still pending, Live confirms', async () => {
    const { observe } = make('live');
    expect((await observe({ ...request, memory: memory('READY') })).observedState).toBe('heartbeat');
    expect((await observe({ ...request, memory: memory('READY') })).observedState).toBe('live');
    expect((await observe({ ...request, memory: { ...memory('READY'), streak: { key: 'READY', count: 2, confirmed: false } } })).observedState).toBe('heartbeat');
  });
  it('a failed Flash Lite check (quota, outage) is answered by Live, and checks pause for a while', async () => {
    const { observe, deps } = make('live', { fallbackMs: 60_000 });
    deps.observeApi.mockRejectedValue(Object.assign(new Error('quota'), { status: 502 }));
    const pending = { ...request, memory: { stepId: STEP, observations: 1, lastState: '', lastCriteria: {}, streak: { key: 'READY', count: 1, confirmed: false } } };
    expect((await observe(pending)).observedState).toBe('live');
    expect((await observe(pending)).observedState).toBe('live');
    expect(deps.observeApi).toHaveBeenCalledTimes(1);
    deps.now.mockReturnValue(61_000);
    deps.observeApi.mockResolvedValue(result('IN_PROGRESS', 'heartbeat'));
    expect((await observe(pending)).observedState).toBe('heartbeat');
  });

  it('at least one /observe look every crossCheckMs, for mistakes Live keeps missing', async () => {
    const { observe, deps } = make('live', { crossCheckMs: 15_000 });
    expect((await observe(request)).observedState).toBe('live');
    deps.now.mockReturnValue(10_000);
    expect((await observe(request)).observedState).toBe('live');
    deps.now.mockReturnValue(15_000);
    expect((await observe(request)).observedState).toBe('heartbeat');
    deps.now.mockReturnValue(20_000);
    expect((await observe(request)).observedState).toBe('live');
  });
});

describe('settings', () => {
  it('streams at 1 fps by default and only settles when not streaming', () => {
    const s = liveSettingsFromEnv();
    expect(s.streamMs).toBe(1000);
    expect(s.settleMs).toBe(0);
  });
  it('?observer= overrides the mode; invalid values fall back to heartbeat', () => {
    expect(liveSettingsFromEnv('?observer=shadow').mode).toBe('shadow');
    expect(liveSettingsFromEnv('?observer=bogus').mode).toBe('heartbeat');
  });
  it('live mode uses the Live pacing; shadow keeps /observe pacing for a fair comparison', () => {
    const live = liveSettingsFromEnv('?observer=live');
    expect(lookSettingsFor(DEFAULT_LOOK_SETTINGS, live).minGapMs).toBe(live.look.minGapMs);
    expect(lookSettingsFor(DEFAULT_LOOK_SETTINGS, { ...live, mode: 'shadow' })).toBe(DEFAULT_LOOK_SETTINGS);
  });
});
