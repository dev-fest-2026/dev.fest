// Replays a recorded clip through the real Heartbeat on a simulated clock, with Gemini mocked
// (fixed answer time), and exports the looks it would send: the current frame and the evidence
// keyframes (docs/visual-perception/HEARTBEAT-EVIDENCE.md). No camera, no network.
//
// Frames come from a browser export: { duration, frames: [{ t, thumb: number[64*48], jpeg640, jpeg480 }] }
// captured about every 400 ms of clip time (t in seconds). Marks: [{ start, end }] in seconds (the actions).
//
//   REPLAY_FRAMES=clip2.frames.json REPLAY_MARKS=clip2.marks.json REPLAY_OUT=clip2.looks.json \
//     npx vitest run --config scripts/vitest.replay.config.mts
//   Options: REPLAY_ANSWER_MS (3000), REPLAY_HISTORY (on), REPLAY_HEARTBEAT (module path, for an A/B
//   against another controller version).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { ObservationResult } from '@guidelens/shared';
import type { HeartbeatDeps, ObserveRequest } from '../src/components/live/heartbeat';
import { DEFAULT_LOOK_SETTINGS } from '../src/components/live/schedule';

const env = process.env;

it('replays the clip', async () => {
  if (!env.REPLAY_FRAMES) return; // nothing to replay (normal test runs)
  const { Heartbeat } = (await import(
    /* @vite-ignore */ env.REPLAY_HEARTBEAT ? resolve(env.REPLAY_HEARTBEAT) : '../src/components/live/heartbeat'
  )) as typeof import('../src/components/live/heartbeat');
  const clip = JSON.parse(readFileSync(env.REPLAY_FRAMES, 'utf8')) as {
    duration: number;
    frames: { t: number; thumb: number[]; jpeg640: string; jpeg480: string }[];
  };
  const marks = env.REPLAY_MARKS ? (JSON.parse(readFileSync(env.REPLAY_MARKS, 'utf8')) as { start: number; end: number }[]) : [];
  const answerMs = Number(env.REPLAY_ANSWER_MS ?? 3000);
  const settings = { ...DEFAULT_LOOK_SETTINGS, history: env.REPLAY_HISTORY !== 'off' };
  expect(Number.isFinite(clip.duration) && clip.duration > 0).toBe(true);
  expect(clip.frames.length).toBeGreaterThan(0);
  clip.frames.forEach((frame, i) => {
    expect(Number.isFinite(frame.t) && frame.t >= 0 && frame.t <= clip.duration).toBe(true);
    if (i > 0) expect(frame.t).toBeGreaterThan(clip.frames[i - 1]!.t);
    expect(frame.thumb).toHaveLength(64 * 48);
  });
  const thumbs = clip.frames.map((f) => Float32Array.from(f.thumb));

  vi.useFakeTimers();
  const start = Date.now();
  // The frame on screen at the current clip time: the last one captured at or before it.
  const index = () => {
    const t = (Date.now() - start) / 1000;
    let i = -1;
    while (i + 1 < clip.frames.length && clip.frames[i + 1]!.t <= t) i++;
    return i;
  };
  const looks: { at: number; frame: number; trigger: string; moving: boolean; previous: { frame: number; secondsAgo: number }[] }[] = [];
  let pendingFrame = -1;
  const deps: HeartbeatDeps = {
    now: () => Date.now(),
    sample: () => thumbs[index()] ?? null,
    capture: async () => {
      pendingFrame = index();
      if (pendingFrame < 0) return { skipped: 'dark' };
      return { frame: `#${pendingFrame}` };
    },
    keyframe: async () => {
      const frame = index();
      return frame < 0 ? null : `#${frame}`;
    },
    observe: (req: ObserveRequest) => {
      looks.push({
        at: (Date.now() - start) / 1000,
        frame: Number(req.frame.slice(1)),
        trigger: req.trigger,
        moving: req.moving,
        previous: (req.previousFrames ?? []).map((p) => ({ frame: Number(p.frame.slice(1)), secondsAgo: p.secondsAgo })),
      });
      const result: ObservationResult = {
        stepId: req.stepId,
        phase: 'IN_PROGRESS',
        message: null,
        highlights: [],
        mistake: null,
        observedState: 'hand',
        change: null,
        guide: null,
        memory: { stepId: req.stepId, observations: looks.length, lastState: 'hand', lastCriteria: {}, streak: null },
      };
      return new Promise((res) => setTimeout(() => res(result), answerMs));
    },
    onBusy: () => undefined,
    onResult: () => undefined,
    onSkipped: () => undefined,
    onError: () => undefined,
    onScene: () => undefined,
  };
  const hb = new Heartbeat('step', settings, deps);
  hb.start();
  await vi.advanceTimersByTimeAsync(clip.duration * 1000);
  hb.stop();
  vi.useRealTimers();

  // Metrics: cadence, looks taken mid-action, delay from an action's end to the next look.
  const inAction = (t: number) => marks.some((m) => t >= m.start && t <= m.end);
  const gaps = looks.slice(1).map((l, i) => +(l.at - looks[i]!.at).toFixed(1));
  const delays = marks.map((m) => {
    const next = looks.find((l) => l.at >= m.end);
    return next ? +(next.at - m.end).toFixed(1) : null;
  });
  // A look is useful when an action ended since the previous look; wasted when no action ended and
  // it was not taken during one (camera-only or noise). An action is covered when a look follows its
  // end before the next action starts.
  const endedBefore = (i: number) =>
    marks.filter((m) => m.end > (i ? looks[i - 1]!.at : -1) && m.end <= looks[i]!.at).length;
  const useful = looks.filter((_, i) => endedBefore(i) > 0).length;
  const wasted = looks.filter((l, i) => endedBefore(i) === 0 && !inAction(l.at)).length;
  const covered = marks.filter((m, k) =>
    looks.some((look) => clip.frames[look.frame]!.t >= m.end &&
      look.at < (marks[k + 1]?.start ?? clip.duration)),
  ).length;
  for (const look of looks) {
    expect(clip.frames[look.frame]!.t).toBeLessThanOrEqual(look.at);
    for (const prior of look.previous)
      expect(clip.frames[prior.frame]!.t).toBeLessThanOrEqual(look.at);
  }
  const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1] : null);
  const summary = {
    looks: looks.length,
    medianGapS: median(gaps),
    gapsS: gaps,
    useful,
    wasted,
    actionsCovered: `${covered}/${marks.length}`,
    midActionLooks: looks.filter((l) => inAction(l.at)).length,
    actionEndToLookS: delays,
    medianActionEndToLookS: median(delays.filter((d): d is number => d !== null)),
    keyframesSent: looks.reduce((n, l) => n + l.previous.length, 0),
    triggers: looks.map((l) => l.trigger).join(' '),
  };
  console.log(JSON.stringify(summary));
  if (env.REPLAY_OUT)
    writeFileSync(
      env.REPLAY_OUT,
      JSON.stringify({
        clip: env.REPLAY_FRAMES,
        answerMs,
        marks,
        summary,
        looks: looks.map((l) => ({
          ...l,
          jpeg: clip.frames[l.frame]!.jpeg640,
          previous: l.previous.map((p) => ({ ...p, jpeg: clip.frames[p.frame]!.jpeg480 })),
        })),
      }),
    );
  expect(looks.length).toBeGreaterThan(0);
});
