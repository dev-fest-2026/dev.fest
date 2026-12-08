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
  memory: { stepId: STEP, observations: 1, lastState: tag, lastCriteria: { c1: 'NOT_YET' }, streak: null },
});
const request = { stepId: STEP, frame: 'F', memory: null, trigger: 'CHANGE' as const, moving: false };

function make(mode: LiveSettings['mode'], over: Partial<LiveSettings> = {}) {
  const settings = { ...liveSettingsFromEnv(), mode, settleMs: 1000, ...over };
  const deps = {
    settings,
    now: () => 0,
    sleep: vi.fn(async () => {}),
    observeApi: vi.fn(async () => result('IN_PROGRESS', 'heartbeat')),
    reportApi: vi.fn(async () => result('MISTAKE', 'live')),
    contextApi: vi.fn(async () => ({ stepId: STEP, text: 'STEP …' })),
    session: {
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

  it('shadow mode: guidance comes from /observe only; Live is posted with the pair', async () => {
    const { observe, deps } = make('shadow');
    const r = await observe(request);
    expect(r.observedState).toBe('heartbeat'); // the Live MISTAKE never reaches the page
    await vi.waitFor(() => expect(deps.reportApi).toHaveBeenCalled());
    expect(deps.reportApi).toHaveBeenCalledWith(
      expect.objectContaining({ mode: 'shadow', shadowOf: expect.objectContaining({ phase: 'IN_PROGRESS' }) }),
    );
  });

  it('a Live failure in shadow mode never fails the look', async () => {
    const { observe, deps } = make('shadow');
    deps.session.report.mockRejectedValue(new Error('down'));
    await expect(observe(request)).resolves.toMatchObject({ observedState: 'heartbeat' });
    await vi.waitFor(() => expect(observe.stats.liveFailures).toBe(1));
  });

  it('drops a report that arrives too late', async () => {
    const { observe, deps } = make('live', { maxAgeMs: 500, fallbackAfter: 9 });
    await expect(observe(request)).rejects.toThrow('too late');
    expect(deps.reportApi).not.toHaveBeenCalled();
    expect(observe.stats.dropped).toBe(1);
  });

  it('never posts a report for a step the attempt already left', async () => {
    const { observe, deps } = make('live');
    deps.contextApi.mockResolvedValue({ stepId: 'other', text: '' });
    await expect(observe(request)).rejects.toMatchObject({ status: 409 });
    expect(deps.session.report).not.toHaveBeenCalled();
  });

  it('falls back to /observe after repeated Live failures', async () => {
    const { observe, deps } = make('live', { fallbackAfter: 2 });
    deps.session.report.mockRejectedValue(new Error('down'));
    await expect(observe(request)).rejects.toThrow('down');
    expect((await observe(request)).observedState).toBe('heartbeat');
    expect(observe.stats.fellBack).toBe(true);
  });

  it('API errors (409, 401…) go to the heartbeat, not the fallback', async () => {
    const { observe, deps } = make('live', { fallbackAfter: 1 });
    deps.reportApi.mockRejectedValue(Object.assign(new Error('conflict'), { status: 409 }));
    await expect(observe(request)).rejects.toMatchObject({ status: 409 });
    expect(observe.stats.fellBack).toBe(false);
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
