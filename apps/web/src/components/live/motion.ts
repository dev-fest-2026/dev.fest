/**
 * Camera motion vs local motion, from sparse optical-flow tracks (flow.ts). No network, no model.
 *
 * A handheld phone shifts, turns and zooms the whole view; a hand or part moves only in one place.
 * `estimateCamera` fits one similarity transform to the tracks that agree (RANSAC), `describeMotion`
 * removes it and reports what still moves on its own, and `MotionSummary` adds that up over time.
 */
import type { Track } from './flow';

/** Similarity transform p' = s·R(angle)·p + (dx, dy), about the image origin. */
export interface CameraModel {
  dx: number;
  dy: number;
  scale: number;
  angle: number;
  inliers: number;
  total: number;
}

type Pt = { x: number; y: number };
type Pair = { p: Pt; q: Pt };

/** Small seeded LCG, so a run is repeatable. */
function lcg(seed = 1): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Least-squares similarity (a = s·cos, b = s·sin) for the given pairs; null if degenerate. */
function fit(pairs: Pair[]): CameraModel | null {
  const n = pairs.length;
  let px = 0, py = 0, qx = 0, qy = 0;
  for (const { p, q } of pairs) {
    px += p.x; py += p.y; qx += q.x; qy += q.y;
  }
  px /= n; py /= n; qx /= n; qy /= n;
  let ss = 0, sa = 0, sb = 0;
  for (const { p, q } of pairs) {
    const ux = p.x - px, uy = p.y - py, vx = q.x - qx, vy = q.y - qy;
    ss += ux * ux + uy * uy;
    sa += ux * vx + uy * vy;
    sb += ux * vy - uy * vx;
  }
  if (ss < 1e-6) return null;
  const a = sa / ss, b = sb / ss;
  return { dx: qx - (a * px - b * py), dy: qy - (b * px + a * py), scale: Math.hypot(a, b), angle: Math.atan2(b, a), inliers: 0, total: n };
}

/** Where the camera model sends a point. */
function apply(m: CameraModel, p: Pt): Pt {
  const a = m.scale * Math.cos(m.angle), b = m.scale * Math.sin(m.angle);
  return { x: a * p.x - b * p.y + m.dx, y: b * p.x + a * p.y + m.dy };
}

const residual = (m: CameraModel | null, { p, q }: Pair) => {
  const e = m ? apply(m, p) : p;
  return { x: q.x - e.x, y: q.y - e.y };
};
const len = (v: Pt) => Math.hypot(v.x, v.y);
const okPairs = (tracks: Track[]): Pair[] => tracks.filter((t) => t.ok).map((t) => ({ p: t.from, q: t.to }));

/** RANSAC over ok tracks: 2-point similarity hypotheses, inlier if residual ≤ threshold px; refit on inliers by least squares. Deterministic given rng. Null when fewer than 3 ok tracks. When inliers are fewer than minInlierShare of ok tracks, the scene has no dominant motion: return the identity model (dx=dy=0, scale=1, angle=0) with inliers = count of ok tracks whose own displacement ≤ threshold. */
export function estimateCamera(
  tracks: Track[],
  { iterations = 64, threshold = 1, minInlierShare = 0.5, rng = lcg() }: { iterations?: number; threshold?: number; minInlierShare?: number; rng?: () => number } = {},
): CameraModel | null {
  const pairs = okPairs(tracks);
  const n = pairs.length;
  if (n < 3) return null;
  const inliersOf = (m: CameraModel | null) => pairs.filter((pr) => len(residual(m, pr)) <= threshold);
  let best: Pair[] = [];
  for (let i = 0; i < iterations; i++) {
    const j = Math.floor(rng() * n), k = Math.floor(rng() * n);
    if (j === k) continue;
    const m = fit([pairs[j]!, pairs[k]!]);
    if (!m) continue;
    const ins = inliersOf(m);
    if (ins.length > best.length) best = ins;
  }
  if (best.length < 2 || best.length < minInlierShare * n) {
    return { dx: 0, dy: 0, scale: 1, angle: 0, inliers: inliersOf(null).length, total: n };
  }
  const m = fit(best)!;
  return { ...m, inliers: inliersOf(m).length, total: n };
}

/** Per-frame motion: how far the camera moved, and what moves on its own. */
export interface MotionSample {
  /** Camera displacement at the image centre, px. */
  camera: number;
  /** Share of ok tracks whose residual after removing the camera model exceeds `moving` px. */
  local: number;
  /** Median residual (px) of those moving tracks; 0 if none. */
  speed: number;
  /** Mean unit direction of moving residuals, null if none or they cancel out. */
  direction: { x: number; y: number } | null;
  /** Normalised (0–1) bounding box of moving tracks' end points, null if none. */
  region: { x0: number; y0: number; x1: number; y1: number } | null;
  /** Share of input tracks that were lost (ok=false): many lost tracks also signal fast motion or occlusion. */
  lost: number;
}

/** Mean unit vectors shorter than this cancel out (no clear direction). */
const MIN_COHERENCE = 0.3;

export function describeMotion(tracks: Track[], model: CameraModel | null, w: number, h: number, { moving = 1.5 }: { moving?: number } = {}): MotionSample {
  const pairs = okPairs(tracks);
  const lost = tracks.length ? (tracks.length - pairs.length) / tracks.length : 0;
  const centre = { x: w / 2, y: h / 2 };
  const c = model ? apply(model, centre) : centre;
  const camera = Math.hypot(c.x - centre.x, c.y - centre.y);
  const movers = pairs.map((pr) => ({ q: pr.q, r: residual(model, pr) })).filter(({ r }) => len(r) > moving);
  if (!movers.length) return { camera, local: 0, speed: 0, direction: null, region: null, lost };

  const lens = movers.map(({ r }) => len(r)).sort((a, b) => a - b);
  const mid = lens.length >> 1;
  const speed = lens.length % 2 ? lens[mid]! : (lens[mid - 1]! + lens[mid]!) / 2;
  let ux = 0, uy = 0;
  for (const { r } of movers) {
    ux += r.x / len(r);
    uy += r.y / len(r);
  }
  const coherence = Math.hypot(ux, uy) / movers.length;
  const direction = coherence < MIN_COHERENCE ? null : { x: ux / Math.hypot(ux, uy), y: uy / Math.hypot(ux, uy) };
  const xs = movers.map(({ q }) => q.x / w), ys = movers.map(({ q }) => q.y / h);
  const region = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  return { camera, local: movers.length / pairs.length, speed, direction, region, lost };
}

/** Local movement summarised over time (for logs and a later "movement summary"), reset after each look. */
export class MotionSummary {
  private lastAt: number | null = null;
  private lastDir: MotionSample['direction'] = null;
  private s = MotionSummary.empty();

  constructor(private readonly activeShare = 0.1) {}

  private static empty() {
    return { activeMs: 0, path: 0, net: { x: 0, y: 0 }, reversals: 0, region: null as MotionSample['region'], cameraPath: 0 };
  }

  add(sample: MotionSample, at: number): void {
    const dt = this.lastAt === null ? 0 : at - this.lastAt;
    this.lastAt = at;
    this.s.path += sample.speed;
    this.s.cameraPath += sample.camera;
    if (sample.direction) {
      this.s.net.x += sample.speed * sample.direction.x;
      this.s.net.y += sample.speed * sample.direction.y;
    }
    const r = sample.region, u = this.s.region;
    if (r) this.s.region = u ? { x0: Math.min(u.x0, r.x0), y0: Math.min(u.y0, r.y0), x1: Math.max(u.x1, r.x1), y1: Math.max(u.y1, r.y1) } : { ...r };
    if (sample.local < this.activeShare) return;
    this.s.activeMs += dt;
    const d = sample.direction, p = this.lastDir;
    if (d && p && d.x * p.x + d.y * p.y < -0.5) this.s.reversals++;
    if (d) this.lastDir = d;
  }

  /** activeMs: time with local motion (sample.local ≥ activeShare, default 0.1); path: sum of speed; net: summed speed×direction vector; reversals: count of direction flips (dot < -0.5 between consecutive active samples) — a repetition proxy; region: union of regions; cameraPath: sum of camera. */
  summary(): { activeMs: number; path: number; net: { x: number; y: number }; reversals: number; region: MotionSample['region']; cameraPath: number } {
    return { ...this.s, net: { ...this.s.net }, region: this.s.region && { ...this.s.region } };
  }

  reset(): void {
    this.lastAt = null;
    this.lastDir = null;
    this.s = MotionSummary.empty();
  }
}
