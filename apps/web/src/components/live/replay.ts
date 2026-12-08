/**
 * EXPERIMENT: metrics for the replay harness (app/dev/replay), comparing signal sources on a recorded
 * clip with Gemini mocked. Pure, so the scoring itself is tested (replay.test.ts).
 */
export interface Action {
  /** Seconds into the clip. */
  start: number;
  end: number;
}

export interface ReplayLook {
  /** Clip time (s) of the frame that was sent. */
  at: number;
  trigger: string;
  moving: boolean;
  /** Flow source: local movement since the previous look (motion.ts MotionSummary), for logs. */
  motion?: unknown;
  diag?: unknown;
  /** Frame as a JPEG data URL (replay `?export=1` only). */
  jpeg?: string;
}

export interface ReplayScore {
  looks: number;
  actions: number;
  looksPerAction: number;
  /** First look after an action ended and before the next one started: it sees the new state. */
  useful: number;
  wasted: number;
  /** Looks at a frame taken while an action was still going on. */
  midAction: number;
  /** Share of actions followed by a look before the next action starts (or the clip ends). */
  covered: number;
  /** Seconds from the end of an action to the first look after it (covered actions only). */
  meanDelay: number | null;
  medianDelay: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export function scoreReplay(looks: ReplayLook[], actions: Action[], clipEnd: number): ReplayScore {
  const sorted = [...actions].sort((a, b) => a.start - b.start);
  const useful = new Set<ReplayLook>();
  const delays: number[] = [];
  sorted.forEach((a, i) => {
    const until = sorted[i + 1]?.start ?? clipEnd;
    const first = looks.find((l) => l.at >= a.end && l.at < until);
    if (!first) return;
    useful.add(first);
    delays.push(first.at - a.end);
  });
  const midAction = looks.filter((l) => sorted.some((a) => l.at >= a.start && l.at < a.end)).length;
  return {
    looks: looks.length,
    actions: sorted.length,
    looksPerAction: sorted.length ? looks.length / sorted.length : 0,
    useful: useful.size,
    wasted: looks.length - useful.size,
    midAction,
    covered: sorted.length ? delays.length / sorted.length : 0,
    meanDelay: delays.length ? delays.reduce((s, d) => s + d, 0) / delays.length : null,
    medianDelay: median(delays),
  };
}

/** Marks as typed or saved: [{start,end}] JSON, or "2.0-3.5, 6-7.2". */
export function parseActions(text: string): Action[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith('[')) {
    const raw = JSON.parse(t) as unknown;
    if (!Array.isArray(raw)) throw new Error('marks: expected a list');
    return raw.map((m) => {
      const { start, end } = m as Action;
      if (typeof start !== 'number' || typeof end !== 'number' || end < start) throw new Error('marks: bad action');
      return { start, end };
    });
  }
  return t.split(/[,\n]+/).map((part) => {
    const [start, end] = part.split('-').map((x) => Number(x.trim()));
    if (!Number.isFinite(start) || !Number.isFinite(end) || end! < start!) throw new Error(`marks: bad range "${part}"`);
    return { start: start!, end: end! };
  });
}
