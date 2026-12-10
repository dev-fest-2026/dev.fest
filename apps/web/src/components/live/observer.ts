import type {
  LiveContext,
  LiveReportInput,
  ObservationResult,
  ObserveStepInput,
  ObserverMode,
} from '@guidelens/shared';
import { OBSERVER_MODES } from '@guidelens/shared';
import type { ObserveRequest } from './heartbeat';
import type { LiveReport } from './liveSession';
import type { LookSettings } from './schedule';

/**
 * EXPERIMENT: which observer answers the heartbeat's looks. The heartbeat (schedule, single flight,
 * generations, pauses) is unchanged; only its observe() is swapped:
 *
 * - heartbeat: today's POST /observe (Flash Lite, one frame).
 * - live:      the frame goes into the Live session (which reports parts only; the API judges them), "Report now.", the report is posted to
 *              /live/report (validated + decide()). When Live is down or too slow, that look is
 *              answered by /observe (with the evidence frames); after repeated failures /observe
 *              answers alone for fallbackMs, then Live is tried again. UNCERTAIN is not a failure:
 *              decide() asks the person for a better view.
 * - shadow:    /observe answers and drives guidance; Live gets the same frame and its report is
 *              posted with the /observe answer for comparison. It is never shown or said.
 */
export interface LiveSettings {
  mode: ObserverMode;
  /** Extra frames into the session between looks (default 1000); 0 = only the looks' frames. */
  streamMs: number;
  /**
   * Wait between a look's frame and "Report now." (the frame is sent again after it). Measured on
   * replay: with 0 and no stream, a lone frame was often not seen (fresh sessions answered from the
   * step text: 56/130 correct states); with 1000 ms, 109/130. With the stream on, recent frames are
   * already there, so the default is 0 then (docs/visual-perception/EXPERIMENT-GEMINI-LIVE.md).
   */
  settleMs: number;
  reportTimeoutMs: number;
  /** A report older than this when it arrives is dropped (the scene may have moved on). */
  maxAgeMs: number;
  /** attempt = one session for the whole attempt; step = a fresh session for every step. */
  sessionScope: 'attempt' | 'step';
  /** Reopen the session after this long, carrying the last observation over as text; 0 = never. */
  rotateMs: number;
  /** Failed Live looks in a row before /observe answers alone for a while (live mode). */
  fallbackAfter: number;
  /** How long /observe answers alone after repeated Live failures, before Live is tried again. */
  fallbackMs: number;
  /**
   * Live mode: at least one /observe (Flash Lite, its own fresh look) this often, so a mistake Live
   * keeps missing is still found; 0 = never. Signals that need a second look (a mistake or "looks
   * done" seen once) are always confirmed by /observe, whatever this is.
   */
  crossCheckMs: number;
  /** Heartbeat pacing while Live answers (cheaper and faster than /observe). */
  look: Pick<LookSettings, 'minGapMs' | 'periodicMs' | 'movingMs'>;
}

const num = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

export const isMode = (v: unknown): v is ObserverMode => OBSERVER_MODES.includes(v as ObserverMode);

/** NEXT_PUBLIC_LIVE_* (literal reads, so Next.js inlines them); `?observer=` overrides the mode. */
export function liveSettingsFromEnv(search = ''): LiveSettings {
  const fromUrl = new URLSearchParams(search).get('observer');
  const fromEnv = process.env.NEXT_PUBLIC_OBSERVER;
  // Replay: the pixel gate alone left an 11.8 s gap that hid an action; a 1 fps stream between
  // looks caught it (4/4 runs). 0 turns the stream off.
  const streamMs = num(process.env.NEXT_PUBLIC_LIVE_STREAM_MS, 1000);
  return {
    mode: isMode(fromUrl) ? fromUrl : isMode(fromEnv) ? fromEnv : 'heartbeat',
    streamMs,
    settleMs: num(process.env.NEXT_PUBLIC_LIVE_SETTLE_MS, streamMs > 0 ? 0 : 1000),
    reportTimeoutMs: num(process.env.NEXT_PUBLIC_LIVE_REPORT_TIMEOUT_MS, 6000),
    maxAgeMs: num(process.env.NEXT_PUBLIC_LIVE_MAX_AGE_MS, 8000),
    fallbackAfter: num(process.env.NEXT_PUBLIC_LIVE_FALLBACK_AFTER, 3),
    fallbackMs: num(process.env.NEXT_PUBLIC_LIVE_FALLBACK_MS, 60_000),
    sessionScope: process.env.NEXT_PUBLIC_LIVE_SESSION === 'step' ? 'step' : 'attempt',
    rotateMs: num(process.env.NEXT_PUBLIC_LIVE_ROTATE_MS, 0),
    crossCheckMs: num(process.env.NEXT_PUBLIC_LIVE_CROSS_CHECK_MS, 15_000),
    look: {
      minGapMs: num(process.env.NEXT_PUBLIC_LIVE_MIN_GAP_MS, 3000),
      periodicMs: num(process.env.NEXT_PUBLIC_LIVE_PERIODIC_MS, 10_000),
      movingMs: num(process.env.NEXT_PUBLIC_LIVE_MOVING_MS, 6000),
    },
  };
}

/** Heartbeat settings for a mode: shadow keeps /observe's pacing so the comparison is fair. */
export function lookSettingsFor(base: LookSettings, live: LiveSettings): LookSettings {
  return live.mode === 'live' ? { ...base, ...live.look } : base;
}

export interface ObserverDeps {
  settings: LiveSettings;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  observeApi: (input: ObserveStepInput) => Promise<ObservationResult>;
  reportApi: (input: LiveReportInput) => Promise<ObservationResult>;
  contextApi: () => Promise<LiveContext>;
  session: {
    start: () => Promise<void>;
    restart: () => void;
    setContext: (text: string) => Promise<void>;
    sendFrame: (frame: string) => boolean;
    report: (timeoutMs: number) => Promise<LiveReport>;
  };
  log: (event: string, detail?: unknown) => void;
}

export type Observe = ((request: ObserveRequest) => Promise<ObservationResult>) & { stats: ObserverStats };
export interface ObserverStats {
  liveReports: number;
  liveFailures: number;
  dropped: number;
  /** Looks answered by /observe because Live was down or too slow. */
  fallbackLooks: number;
  /** Looks sent to /observe on purpose: a confirmation, or the regular cross-check. */
  checkLooks: number;
  /** /observe is answering alone right now (after repeated Live failures). */
  fellBack: boolean;
}

export function createObserve(deps: ObserverDeps): Observe {
  const { settings: s } = deps;
  const stats: ObserverStats = { liveReports: 0, liveFailures: 0, dropped: 0, fallbackLooks: 0, checkLooks: 0, fellBack: false };
  let lastObserveAt = deps.now();
  /** Flash Lite checks are skipped until then, after one failed (quota or outage): Live answers. */
  let checksOffUntil = 0;
  /** The pending streak Flash Lite last checked: checked once only. */
  let checkedStreak: string | null = null;
  let fallbackUntil = 0;
  let contextStep: string | null = null;
  let openedAt = 0;
  let failuresInRow = 0;
  /** Shadow Live keeps its own memory chain, so its confirmations work as they would live. */
  let shadowMemory: ObservationResult['memory'] | null = null;

  /** Frame → session → report. Null when Live could not answer in time. */
  async function askLive(request: ObserveRequest) {
    const capturedAt = new Date().toISOString();
    const newStep = contextStep !== request.stepId;
    const fresh =
      (newStep && s.sessionScope === 'step' && contextStep !== null) ||
      (s.rotateMs > 0 && contextStep !== null && deps.now() - openedAt >= s.rotateMs);
    if (fresh) {
      deps.session.restart();
      deps.log('live:fresh', newStep ? 'step' : 'rotate');
    }
    if (newStep || fresh) {
      const ctx = await deps.contextApi();
      // The attempt moved on while asking: the heartbeat drops this look anyway.
      if (ctx.stepId !== request.stepId) throw Object.assign(new Error('Step changed'), { status: 409 });
      // No earlier observation is handed over: Live reports what it sees, never what was said before.
      await deps.session.setContext(ctx.text);
      contextStep = request.stepId;
      openedAt = deps.now();
    }
    // A session that dropped takes no frames: reopen first, or Live would report without a picture.
    if (!deps.session.sendFrame(request.frame)) {
      await deps.session.start();
      deps.session.sendFrame(request.frame);
    }
    if (s.settleMs > 0) {
      await deps.sleep(s.settleMs);
      deps.session.sendFrame(request.frame);
    }
    const report = await deps.session.report(s.reportTimeoutMs);
    if (report.latencyMs > s.maxAgeMs) {
      stats.dropped++;
      deps.log('live:stale', { latencyMs: report.latencyMs });
      return null;
    }
    stats.liveReports++;
    return { ...report, capturedAt };
  }

  /** Report → API (validation, guard, decide). */
  function postLive(
    request: ObserveRequest,
    report: NonNullable<Awaited<ReturnType<typeof askLive>>>,
    shadowOf: LiveReportInput['shadowOf'],
    mode: 'live' | 'shadow',
  ) {
    return deps.reportApi({
      capturedAt: report.capturedAt,
      stepId: request.stepId,
      report: report.args,
      memory: request.memory,
      trigger: request.trigger,
      moving: request.moving,
      mode,
      latencyMs: report.latencyMs,
      framesSent: report.framesSent,
      totalTokens: report.totalTokens,
      shadowOf,
    });
  }

  const observeApi = (request: ObserveRequest) => {
    lastObserveAt = deps.now();
    return deps.observeApi({
      stepId: request.stepId,
      frame: request.frame,
      memory: request.memory,
      trigger: request.trigger,
      moving: request.moving,
      previousFrames: request.previousFrames,
    });
  };

  /**
   * Live mode: which looks Flash Lite answers instead of Live. A mistake or "looks done" seen once
   * is confirmed by a fresh, independent look (the second look decides what is said or shown); and
   * at least every crossCheckMs one look is Flash Lite's, for mistakes Live keeps missing.
   */
  function flashLiteLook(request: ObserveRequest): string | null {
    if (deps.now() < checksOffUntil) return null;
    const streak = request.memory?.stepId === request.stepId ? request.memory.streak : null;
    if (streak && !streak.confirmed && (streak.key === 'READY' || /^(KNOWN|PREMATURE|UNEXPECTED|VIOLATED|PART):/.test(streak.key))) {
      // Once per streak: if Flash Lite could not see the part (the streak is still pending after
      // its look), Live's next look confirms; formal verification still decides (Arduino run 6).
      const id = `${request.stepId}|${streak.key}|${streak.count}`;
      if (id !== checkedStreak) {
        checkedStreak = id;
        return `confirm ${streak.key}`;
      }
    }
    if (s.crossCheckMs > 0 && deps.now() - lastObserveAt >= s.crossCheckMs) return 'crossCheck';
    return null;
  }

  const observe = (async (request: ObserveRequest) => {
    if (s.mode === 'heartbeat') return observeApi(request);

    if (s.mode === 'shadow') {
      const started = deps.now();
      const heartbeat = observeApi(request);
      // Live is asked at the same moment as /observe, so both judge the same picture. Its report is
      // posted once /observe has answered (for the pair), or without a pair if /observe failed.
      const paired = heartbeat.then(
        (result) => ({
          phase: result.phase,
          change: result.change,
          observedState: result.observedState.slice(0, 500),
          criteria: result.memory.lastCriteria,
          latencyMs: Math.round(deps.now() - started),
        }),
        () => null,
      );
      // Not awaited and never returned: Live must not steer guidance in shadow mode.
      void (async () => {
        const report = await askLive(request);
        const shadowOf = await paired;
        if (!report) return;
        const memory = shadowMemory?.stepId === request.stepId ? shadowMemory : null;
        const live = await postLive({ ...request, memory }, report, shadowOf, 'shadow');
        shadowMemory = live.memory;
        deps.log('shadow:pair', { heartbeat: shadowOf, live: { phase: live.phase, change: live.change, state: live.observedState } });
      })().catch((e: Error) => {
        stats.liveFailures++;
        deps.log('shadow:liveFailed', e.message);
      });
      return heartbeat;
    }

    // Live mode. After repeated failures /observe answers alone for a while; then Live again
    // (the session reconnects on its own meanwhile).
    if (stats.fellBack) {
      if (deps.now() < fallbackUntil) return observeApi(request);
      stats.fellBack = false;
      failuresInRow = 0;
      deps.log('live:retry');
    }
    const check = flashLiteLook(request);
    if (check) {
      stats.checkLooks++;
      deps.log('live:check', check);
      try {
        return await observeApi(request);
      } catch (e) {
        const status = (e as { status?: number }).status;
        if (status && status < 500 && status !== 429) throw e; // 409, 401…: the heartbeat handles it
        // Flash Lite down or out of quota: Live answers this look and the next ones for a while,
        // instead of every pending confirmation failing (run 5, Arduino video: guidance stopped).
        checksOffUntil = deps.now() + s.fallbackMs;
        checkedStreak = null; // never answered: it may be checked again after the pause
        deps.log('live:checkFailed', (e as Error).message);
      }
    }
    let failure: Error;
    try {
      const report = await askLive(request);
      if (report) {
        const result = await postLive(request, report, null, 'live');
        failuresInRow = 0;
        return result;
      }
      failure = new Error('Live answer arrived too late');
    } catch (e) {
      if ((e as { status?: number }).status) throw e; // API answered (409, 401…): the heartbeat handles it
      failure = e as Error;
    }
    // Live down or too slow: this look is answered by /observe, never left without guidance.
    stats.liveFailures++;
    stats.fallbackLooks++;
    if (++failuresInRow >= s.fallbackAfter) {
      stats.fellBack = true;
      fallbackUntil = deps.now() + s.fallbackMs;
      deps.log('live:fallback', failure.message);
    } else deps.log('live:lookFallback', failure.message);
    return observeApi(request);
  }) as Observe;
  observe.stats = stats;
  return observe;
}
