'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { LiveContext, LiveReportInput, LiveSession, ObservationResult, ObserveStepInput } from '@guidelens/shared';
import { api } from '@/lib/api';
import { LiveSessionClient, type SocketLike } from './liveSession';
import { createObserve, liveSettingsFromEnv, type Observe, type ObserverStats } from './observer';

/**
 * EXPERIMENT: the observe() the heartbeat calls, per observer mode (observer.ts). In live and shadow
 * modes it owns one Live session for the attempt, closed when the camera closes. With streamMs > 0,
 * extra frames go into the session between looks (`stream`).
 */
export function useObserver(attemptId: string, active: boolean, observeHeartbeat: (input: ObserveStepInput) => Promise<ObservationResult>) {
  const settings = useMemo(() => liveSettingsFromEnv(typeof window === 'undefined' ? '' : window.location.search), []);
  const [stats, setStats] = useState<ObserverStats | null>(null);
  const [live, setLive] = useState<{ observe: Observe; session: LiveSessionClient | null } | null>(null);
  const heartbeatRef = useRef(observeHeartbeat);
  useEffect(() => {
    heartbeatRef.current = observeHeartbeat;
  }, [observeHeartbeat]);

  useEffect(() => {
    if (!active) return;
    const log = (event: string, detail?: unknown) => {
      console.info(`[observer:${settings.mode}] ${event}`, detail ?? '');
      setStats(observe.stats && { ...observe.stats });
      // Also in the API log, so a silent observer can be explained afterwards.
      if (settings.mode === 'heartbeat' || event === 'live:unprompted' || event === 'shadow:pair') return;
      const text = detail === undefined ? '' : typeof detail === 'string' ? detail : JSON.stringify(detail);
      void api(`/attempts/${attemptId}/live/event`, { method: 'POST', json: { event, detail: text.slice(0, 500) } }).catch(() => undefined);
    };
    const session =
      settings.mode === 'heartbeat'
        ? null
        : new LiveSessionClient({
            token: () => api<LiveSession>(`/attempts/${attemptId}/live/session`, { method: 'POST' }),
            connect: (url) => new WebSocket(url) as unknown as SocketLike,
            now: () => performance.now(),
            log,
          });
    const observe = createObserve({
      settings,
      now: () => performance.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      observeApi: (input) => heartbeatRef.current(input),
      reportApi: (input: LiveReportInput) => api<ObservationResult>(`/attempts/${attemptId}/live/report`, { method: 'POST', json: input }),
      contextApi: () => api<LiveContext>(`/attempts/${attemptId}/live/context`),
      session: session ?? { start: async () => {}, restart: () => {}, setContext: async () => {}, sendFrame: () => false, report: () => Promise.reject(new Error('no session')) },
      log,
    });
    setLive({ observe, session });
    if (session) void session.start().catch((e: Error) => log('live:startFailed', e.message));
    return () => {
      session?.close();
      setLive(null);
    };
  }, [active, attemptId, settings]);

  return {
    settings,
    stats,
    observe: live?.observe ?? null,
    /** Sends a frame into the stream between looks (no report asked). */
    stream: (frame: string) => live?.session?.sendFrame(frame) ?? false,
  };
}
