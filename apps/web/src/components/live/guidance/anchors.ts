/**
 * Spatial anchors (docs/spatial-guidance, Phase 3): keep a Gemini-located box on its part while the
 * part or the camera moves, and give it up when the part can no longer be followed.
 *
 * Gemini answers about a frame that is already 1.5–9 s old. The tracker keeps the last few seconds
 * of small grey camera samples; `seed` finds the sample the answer is about, picks textured points
 * inside the box there (flow.ts, Shi–Tomasi) and follows them through every later sample to now
 * (pyramidal Lucas–Kanade with a forward-backward check). After that, each new sample moves every
 * anchor by the median motion of its points; points that disagree with the majority are dropped.
 *
 * An anchor is lost, and `get` returns null, when too few of its points survive or it leaves the
 * picture. Nothing re-acquires it locally: the next Gemini answer seeds it again. Task-agnostic: an
 * anchor is a box and a set of points, never a finger or a screw.
 */
import { goodFeatures, pyramid, trackLK, type Gray, type Pt } from './flow';
import type { GridBox } from './scene';

export const TRACK_W = 160;
export const TRACK_H = 120;

export interface AnchorOptions {
  /** Points followed per anchor. */
  maxPoints: number;
  /** Fewer surviving points than this (or than minShare of the seeded ones) and the anchor is lost. */
  minPoints: number;
  minShare: number;
  /** How far back samples are kept, to bridge Gemini's delay. */
  historyMs: number;
  /** A seed is refused when no kept sample is this close to the analysed frame's time. */
  matchMs: number;
  levels: number;
}

export const DEFAULT_ANCHOR_OPTIONS: AnchorOptions = {
  maxPoints: 30,
  minPoints: 4,
  minShare: 0.3,
  historyMs: 10_000,
  matchMs: 300,
  levels: 3,
};

export interface AnchorState {
  /** Where the part is now. */
  box: GridBox;
  /** The box Gemini gave when the anchor was seeded; graphics placed against it move with the part. */
  origin: GridBox;
  /** Share of the seeded points still followed, 0–1. */
  confidence: number;
}

interface Anchor {
  /** Box in tracker pixels: centre and size. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  pts: Pt[];
  seeded: number;
  origin: GridBox;
}

interface Sample {
  t: number;
  data: Uint8ClampedArray;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

export class AnchorTracker {
  private readonly opts: AnchorOptions;
  private samples: Sample[] = [];
  private last: Gray[] | null = null;
  private anchors = new Map<string, Anchor>();
  /** Increases with every sample, so a renderer knows when anchors may have moved. */
  version = 0;

  constructor(
    private readonly w = TRACK_W,
    private readonly h = TRACK_H,
    opts: Partial<AnchorOptions> = {},
  ) {
    this.opts = { ...DEFAULT_ANCHOR_OPTIONS, ...opts };
  }

  /** Add the newest grey sample (w×h, row-major 0–255) taken at time t (ms) and move every anchor to it. */
  push(gray: ArrayLike<number>, t: number): void {
    const data = Uint8ClampedArray.from(gray);
    const pyr = pyramid(this.gray(data), this.opts.levels);
    if (this.last) for (const [id, a] of this.anchors) if (!this.step(a, this.last, pyr)) this.anchors.delete(id);
    this.last = pyr;
    this.version++;
    this.samples.push({ t, data });
    while (this.samples.length && this.samples[0]!.t < t - this.opts.historyMs) this.samples.shift();
  }

  /**
   * Place (or replace) anchor `id` on a box Gemini gave for the frame captured at `capturedAt`, and
   * carry it forward to the newest sample. Returns false, and leaves no anchor, when that frame is no
   * longer kept, the box has too little texture to follow, or the part is lost on the way.
   */
  seed(id: string, box: GridBox, capturedAt: number): boolean {
    this.anchors.delete(id);
    const i = this.closest(capturedAt);
    if (i < 0) return false;
    const [y0, x0, y1, x1] = box.map((v) => Math.min(1000, Math.max(0, v))) as GridBox;
    const px = { x0: (x0 / 1000) * this.w, x1: (x1 / 1000) * this.w, y0: (y0 / 1000) * this.h, y1: (y1 / 1000) * this.h };
    if (px.x1 - px.x0 < 2 || px.y1 - px.y0 < 2) return false;
    const first = this.gray(this.samples[i]!.data);
    const side = Math.min(px.x1 - px.x0, px.y1 - px.y0);
    const pts = goodFeatures(first, { max: 400, minDistance: Math.max(2, Math.min(6, side / 5)), quality: 0.02, border: 4 })
      .filter((p) => p.x >= px.x0 && p.x <= px.x1 && p.y >= px.y0 && p.y <= px.y1)
      .slice(0, this.opts.maxPoints);
    if (pts.length < this.opts.minPoints) return false;
    const a: Anchor = { cx: (px.x0 + px.x1) / 2, cy: (px.y0 + px.y1) / 2, w: px.x1 - px.x0, h: px.y1 - px.y0, pts, seeded: pts.length, origin: [y0, x0, y1, x1] };
    let prev = pyramid(first, this.opts.levels);
    for (let j = i + 1; j < this.samples.length; j++) {
      const next = j === this.samples.length - 1 && this.last ? this.last : pyramid(this.gray(this.samples[j]!.data), this.opts.levels);
      if (!this.step(a, prev, next)) return false;
      prev = next;
    }
    this.anchors.set(id, a);
    return true;
  }

  get(id: string): AnchorState | null {
    const a = this.anchors.get(id);
    if (!a) return null;
    const g = (v: number, size: number) => Math.min(1000, Math.max(0, (v / size) * 1000));
    return {
      box: [g(a.cy - a.h / 2, this.h), g(a.cx - a.w / 2, this.w), g(a.cy + a.h / 2, this.h), g(a.cx + a.w / 2, this.w)],
      origin: a.origin,
      confidence: a.pts.length / a.seeded,
    };
  }

  drop(id: string): void {
    this.anchors.delete(id);
  }

  clear(): void {
    this.anchors.clear();
    this.version++;
  }

  private gray(data: Uint8ClampedArray): Gray {
    return { data: Float32Array.from(data), w: this.w, h: this.h };
  }

  private closest(t: number): number {
    let best = -1;
    let gap = this.opts.matchMs;
    this.samples.forEach((s, i) => {
      const d = Math.abs(s.t - t);
      if (d <= gap) [best, gap] = [i, d];
    });
    return best;
  }

  /** Move an anchor from one sample to the next; false when it is lost. */
  private step(a: Anchor, prev: Gray[], next: Gray[]): boolean {
    const need = Math.max(this.opts.minPoints, Math.ceil(this.opts.minShare * a.seeded));
    const ok = trackLK(prev, next, a.pts, { levels: this.opts.levels }).filter((t) => t.ok);
    if (ok.length < need) return false;
    const mdx = median(ok.map((t) => t.to.x - t.from.x));
    const mdy = median(ok.map((t) => t.to.y - t.from.y));
    const tol = 1.5 + 0.5 * Math.hypot(mdx, mdy);
    const kept = ok.filter((t) => Math.hypot(t.to.x - t.from.x - mdx, t.to.y - t.from.y - mdy) <= tol);
    if (kept.length < need) return false;
    const dx = median(kept.map((t) => t.to.x - t.from.x));
    const dy = median(kept.map((t) => t.to.y - t.from.y));
    // Scale (moving closer or away): median change of each point's distance to the points' centre.
    const c0 = { x: median(kept.map((t) => t.from.x)), y: median(kept.map((t) => t.from.y)) };
    const c1 = { x: median(kept.map((t) => t.to.x)), y: median(kept.map((t) => t.to.y)) };
    const ratios = kept
      .map((t) => [Math.hypot(t.from.x - c0.x, t.from.y - c0.y), Math.hypot(t.to.x - c1.x, t.to.y - c1.y)] as const)
      .filter(([d0]) => d0 > 2)
      .map(([d0, d1]) => d1 / d0);
    const scale = ratios.length >= 3 ? Math.min(1.1, Math.max(0.9, median(ratios))) : 1;
    a.cx += dx;
    a.cy += dy;
    a.w *= scale;
    a.h *= scale;
    a.pts = kept.map((t) => t.to);
    return a.cx >= 0 && a.cx <= this.w && a.cy >= 0 && a.cy <= this.h;
  }
}
