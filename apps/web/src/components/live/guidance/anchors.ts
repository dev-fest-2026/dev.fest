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
 *
 * A small, plain part (a finger, a screw) often has too little texture to follow. `seedWithin` puts it
 * on a parent anchor instead (the hand, the panel): it moves and scales with the parent, and is given
 * up when its own patch stops looking like it did (the part itself moved, which is the action) or the
 * parent is lost (§20).
 */
import { goodFeatures, pyramid, trackLK, type Gray, type Pt } from './flow';
import type { GridBox } from './scene';

export const TRACK_W = 160;
export const TRACK_H = 120;
/** Five missed samples at the normal 100 ms cadence break tracking continuity. */
const FRAME_GAP_MS = 500;
/** Normalized change against the original anchor patch that invalidates its observation. */
const ANCHOR_PATCH_CHANGE = 0.08;

export interface AnchorOptions {
  /** Points followed per anchor. */
  maxPoints: number;
  localSeedFeatures: boolean;
  /** A part on a parent is given up when its patch differs from the seeded one by more than this (0–1). */
  partChange: number;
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
  localSeedFeatures: false,
  partChange: 0.12,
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
  allowAlias: boolean;
  patch: Float32Array;
}

/** A part that moves with its parent anchor: offset and size in units of the parent's width. */
interface Part {
  parent: string;
  ox: number;
  oy: number;
  w: number;
  h: number;
  origin: GridBox;
  patch: Float32Array;
}

const PATCH = 8;

interface Sample {
  t: number;
  data: Uint8ClampedArray;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Mean absolute difference of two mean-removed patches, 0–1. */
export function patchChange(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || !a.length) return 1;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i]! - b[i]!);
  return s / a.length / 255;
}

export class AnchorTracker {
  private readonly opts: AnchorOptions;
  private samples: Sample[] = [];
  private last: Gray[] | null = null;
  private continuousSince = Infinity;
  private ambiguityAt = -Infinity;
  private overlapAt: number | null = null;
  private anchors = new Map<string, Anchor>();
  private parts = new Map<string, Part>();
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
    const previous = this.samples.at(-1);
    if (!Number.isFinite(t) || (previous && t <= previous.t)) return;
    if (!previous || t - previous.t > FRAME_GAP_MS) {
      this.clear();
      this.samples = [];
      this.last = null;
      this.continuousSince = t;
    }
    const data = Uint8ClampedArray.from(gray);
    const pyr = pyramid(this.gray(data), this.opts.levels);
    if (this.last) this.advance(this.anchors, this.last, pyr, t);
    this.last = pyr;
    for (const [id, part] of this.parts) {
      const box = this.partBox(part);
      if (!box || patchChange(part.patch, this.patch(data, box)) > this.opts.partChange) this.parts.delete(id);
    }
    this.version++;
    this.samples.push({ t, data });
    while (this.samples.length && this.samples[0]!.t < t - this.opts.historyMs) this.samples.shift();
  }

  /**
   * Place (or replace) anchor `id` on a box Gemini gave for the frame captured at `capturedAt`, and
   * carry it forward to the newest sample. Returns false, and leaves no anchor, when that frame is no
   * longer kept, the box has too little texture to follow, or the part is lost on the way.
   */
  seed(id: string, box: GridBox, capturedAt: number, allowAlias = false): boolean {
    this.seedAll([{ id, box, allowAlias }], capturedAt);
    return this.anchors.has(id);
  }

  /** Replay co-observed objects together so a crossing during the model delay can lose identity. */
  seedAll(boxes: readonly { id: string; box: GridBox; allowAlias?: boolean }[], capturedAt: number): void {
    for (const { id } of boxes) this.drop(id);
    const i = this.closest(capturedAt);
    if (i < 0) return;
    const first = this.gray(this.samples[i]!.data);
    const placed = new Map<string, Anchor>();
    for (const { id, box, allowAlias = false } of boxes) {
      const anchor = this.makeAnchor(box, first, allowAlias);
      if (anchor) placed.set(id, anchor);
    }
    this.dropAmbiguous(placed, capturedAt);
    let prev = pyramid(first, this.opts.levels);
    for (let j = i + 1; j < this.samples.length && placed.size; j++) {
      const sample = this.samples[j]!;
      const next = j === this.samples.length - 1 && this.last ? this.last : pyramid(this.gray(sample.data), this.opts.levels);
      const tracked = placed.size;
      this.advance(placed, prev, next, sample.t);
      // A replayed observation that lost a track must not fall back to static coordinates.
      if (placed.size < tracked) this.ambiguityAt = Math.max(this.ambiguityAt, sample.t);
      prev = next;
    }
    for (const [id, anchor] of placed) this.anchors.set(id, anchor);
    const latest = this.samples.at(-1);
    if (latest) this.dropAmbiguous(this.anchors, latest.t);
  }

  private makeAnchor(box: GridBox, first: Gray, allowAlias: boolean): Anchor | null {
    const [y0, x0, y1, x1] = box.map((v) => Math.min(1000, Math.max(0, v))) as GridBox;
    const px = { x0: (x0 / 1000) * this.w, x1: (x1 / 1000) * this.w, y0: (y0 / 1000) * this.h, y1: (y1 / 1000) * this.h };
    if (px.x1 - px.x0 < 2 || px.y1 - px.y0 < 2) return null;
    const side = Math.min(px.x1 - px.x0, px.y1 - px.y0);
    const distance = Math.max(2, Math.min(6, side / 5));
    let pts: Pt[];
    if (this.opts.localSeedFeatures) {
      // Keep the gradient window around the seed box without ranking against distant texture.
      const x0 = Math.max(0, Math.floor(px.x0) - 4);
      const y0 = Math.max(0, Math.floor(px.y0) - 4);
      const w = Math.min(this.w, Math.ceil(px.x1) + 5) - x0;
      const h = Math.min(this.h, Math.ceil(px.y1) + 5) - y0;
      const data = new Float32Array(w * h);
      for (let y = 0; y < h; y++) {
        const start = (y0 + y) * this.w + x0;
        data.set(first.data.subarray(start, start + w), y * w);
      }
      pts = goodFeatures({ data, w, h }, { max: 400, minDistance: distance, quality: 0.02, border: 4 })
        .map(({ x, y }) => ({ x: x + x0, y: y + y0 }));
    } else {
      pts = goodFeatures(first, { max: 400, minDistance: distance, quality: 0.02, border: 4 });
    }
    pts = pts.filter((p) => p.x >= px.x0 && p.x <= px.x1 && p.y >= px.y0 && p.y <= px.y1)
      .slice(0, this.opts.maxPoints);
    if (pts.length < this.opts.minPoints) return null;
    return { cx: (px.x0 + px.x1) / 2, cy: (px.y0 + px.y1) / 2, w: px.x1 - px.x0, h: px.y1 - px.y0, pts, seeded: pts.length, origin: [y0, x0, y1, x1], allowAlias, patch: this.patch(first.data, px) };
  }

  /**
   * Place part `id` on the parent anchor `parentId`, seeded from the same answer: `box` is in the
   * frame captured at `capturedAt`, like the parent's origin. False when the parent is not followed,
   * or the part no longer looks as it did in that frame (it moved during Gemini's delay).
   */
  seedWithin(id: string, parentId: string, box: GridBox, capturedAt: number): boolean {
    this.parts.delete(id);
    const p = this.anchors.get(parentId);
    const latest = this.samples.at(-1);
    const i = this.closest(capturedAt);
    if (!p || !latest || i < 0) return false;
    const [y0, x0, y1, x1] = box.map((v) => Math.min(1000, Math.max(0, v))) as GridBox;
    const [py0, px0, py1, px1] = p.origin;
    const pw = ((px1 - px0) / 1000) * this.w;
    if (pw < 2 || x1 <= x0 || y1 <= y0) return false;
    const px = (v: number) => (v / 1000) * this.w;
    const py = (v: number) => (v / 1000) * this.h;
    const part: Part = {
      parent: parentId,
      ox: (px((x0 + x1) / 2) - px((px0 + px1) / 2)) / pw,
      oy: (py((y0 + y1) / 2) - py((py0 + py1) / 2)) / pw,
      w: (px(x1) - px(x0)) / pw,
      h: (py(y1) - py(y0)) / pw,
      origin: [y0, x0, y1, x1],
      patch: new Float32Array(0),
    };
    const now = this.partBox(part);
    if (!now) return false;
    part.patch = this.patch(this.samples[i]!.data, { x0: px(x0), y0: py(y0), x1: px(x1), y1: py(y1) });
    if (patchChange(part.patch, this.patch(latest.data, now)) > this.opts.partChange) return false;
    this.parts.set(id, part);
    return true;
  }

  get clearViewPrompt(): string | null {
    return this.overlapAt === null ? null : 'Show a clearer view. Separate the overlapping objects, then look again.';
  }

  isAfterOverlap(capturedAt: number): boolean {
    return this.overlapAt === null || capturedAt > this.overlapAt;
  }

  /** Release the hold only when a fresh, identified target is successfully tracked. */
  confirmClearView(id: string, capturedAt: number, now: number): void {
    if (this.overlapAt === null || !this.canPlace(now, capturedAt) || !this.get(id)) return;
    this.overlapAt = null;
    this.version++;
  }

  /** A live sample and an observation from the same uninterrupted, bounded history. */
  canPlace(now: number, capturedAt: number): boolean {
    const latest = this.samples.at(-1);
    return !!latest && now >= latest.t && now - latest.t <= FRAME_GAP_MS &&
      capturedAt >= this.continuousSince && capturedAt > this.ambiguityAt && now >= capturedAt && now - capturedAt <= this.opts.historyMs;
  }

  get(id: string): AnchorState | null {
    const part = this.parts.get(id);
    if (part) {
      const box = this.partBox(part);
      const p = this.anchors.get(part.parent);
      if (!box || !p) return null;
      const g = (v: number, size: number) => Math.min(1000, Math.max(0, (v / size) * 1000));
      return { box: [g(box.y0, this.h), g(box.x0, this.w), g(box.y1, this.h), g(box.x1, this.w)], origin: part.origin, confidence: p.pts.length / p.seeded };
    }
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
    this.parts.delete(id);
  }

  clear(): void {
    this.anchors.clear();
    this.parts.clear();
    this.version++;
  }

  /** A part's box now, in tracker pixels, from its parent's position and size. */
  private partBox(part: Part): { x0: number; y0: number; x1: number; y1: number } | null {
    const p = this.anchors.get(part.parent);
    if (!p) return null;
    const cx = p.cx + part.ox * p.w;
    const cy = p.cy + part.oy * p.w;
    const hw = (part.w * p.w) / 2;
    const hh = (part.h * p.w) / 2;
    if (cx < 0 || cx > this.w || cy < 0 || cy > this.h) return null;
    return { x0: cx - hw, y0: cy - hh, x1: cx + hw, y1: cy + hh };
  }

  /** The box's look as PATCH×PATCH grey values, mean removed (light changes do not count). */
  private patch(data: ArrayLike<number>, b: { x0: number; y0: number; x1: number; y1: number }): Float32Array {
    const out = new Float32Array(PATCH * PATCH);
    for (let j = 0; j < PATCH; j++)
      for (let i = 0; i < PATCH; i++) {
        const x = Math.min(this.w - 1, Math.max(0, Math.round(b.x0 + ((i + 0.5) / PATCH) * (b.x1 - b.x0))));
        const y = Math.min(this.h - 1, Math.max(0, Math.round(b.y0 + ((j + 0.5) / PATCH) * (b.y1 - b.y0))));
        out[j * PATCH + i] = data[y * this.w + x]!;
      }
    const mean = out.reduce((s, v) => s + v, 0) / out.length;
    return out.map((v) => v - mean);
  }

  private gray(data: Uint8ClampedArray): Gray {
    return { data: Float32Array.from(data), w: this.w, h: this.h };
  }

  private closest(t: number): number {
    if (t < this.continuousSince || t <= this.ambiguityAt) return -1;
    let best = -1;
    let gap = this.opts.matchMs;
    this.samples.forEach((s, i) => {
      const d = Math.abs(s.t - t);
      if (d <= gap) [best, gap] = [i, d];
    });
    return best;
  }

  private advance(anchors: Map<string, Anchor>, prev: Gray[], next: Gray[], t: number): void {
    const lost = new Set<string>();
    for (const [id, anchor] of anchors) {
      if (!this.step(anchor, prev, next)) {
        lost.add(id);
        continue;
      }
      const { cx, cy, w, h, patch } = anchor;
      const current = this.patch(next[0]!.data, { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 });
      if (patchChange(patch, current) > ANCHOR_PATCH_CHANGE) {
        // A patch break can reveal the occlusion before the boxes substantially overlap.
        this.dropAmbiguous(anchors, t, 0.01);
        // All of these anchors describe an older scene. Do not let surviving points keep it visible.
        anchors.clear();
        this.ambiguityAt = Math.max(this.ambiguityAt, t);
        return;
      }
    }
    this.dropAmbiguous(anchors, t);
    for (const id of lost) anchors.delete(id);
  }

  /** Similar-sized, independently located anchors cannot keep identity through substantial overlap. */
  private dropAmbiguous(anchors: Map<string, Anchor>, t: number, minOverlap = 0.25): void {
    const entries = [...anchors];
    const ambiguous = new Set<string>();
    const area = ([y0, x0, y1, x1]: GridBox) => (y1 - y0) * (x1 - x0);
    const intersection = (a: GridBox, b: GridBox) =>
      Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) *
      Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
    const box = ({ cx, cy, w, h }: Anchor): GridBox => [cy - h / 2, cx - w / 2, cy + h / 2, cx + w / 2];
    for (const [i, [id, a]] of entries.entries()) {
      for (let j = i + 1; j < entries.length; j++) {
        const [otherId, b] = entries[j]!;
        const sizeA = a.w * a.h;
        const sizeB = b.w * b.h;
        const smaller = Math.min(sizeA, sizeB);
        if (smaller < 0.5 * Math.max(sizeA, sizeB)) continue;
        // A guide and an object can name the same seeded patch.
        if ((a.allowAlias || b.allowAlias) &&
          intersection(a.origin, b.origin) >= 0.8 * Math.min(area(a.origin), area(b.origin))) continue;
        if (intersection(box(a), box(b)) < minOverlap * smaller) continue;
        ambiguous.add(id);
        ambiguous.add(otherId);
      }
    }
    if (ambiguous.size) {
      this.ambiguityAt = Math.max(this.ambiguityAt, t);
      this.overlapAt = Math.max(this.overlapAt ?? -Infinity, t);
    }
    for (const id of ambiguous) anchors.delete(id);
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
