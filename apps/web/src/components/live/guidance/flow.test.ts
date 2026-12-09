import { describe, expect, it } from 'vitest';
import { goodFeatures, pyramid, trackLK, type Gray, type Pt } from './flow';

const W = 160;
const H = 120;

// Synthetic texture: seeded Gaussian blobs, smooth and non-repeating, so it can be shifted by any
// sub-pixel amount exactly by evaluating it at (x - dx, y - dy).
function blobs(seed: number, count = 120) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return Array.from({ length: count }, () => ({
    x: rnd() * (W + 60) - 30,
    y: rnd() * (H + 60) - 30,
    r: 3 + rnd() * 5,
    a: (rnd() - 0.5) * 160,
  }));
}
const BLOBS = blobs(11);

function texture(dx = 0, dy = 0, flat?: (x: number, y: number) => boolean): Gray {
  const data = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (flat?.(x, y)) {
        data[y * W + x] = 128;
        continue;
      }
      let v = 128;
      for (const b of BLOBS) {
        const d2 = (x - dx - b.x) ** 2 + (y - dy - b.y) ** 2;
        if (d2 < 9 * b.r * b.r) v += b.a * Math.exp(-d2 / (2 * b.r * b.r));
      }
      data[y * W + x] = v;
    }
  return { data, w: W, h: H };
}

const flatImage = (): Gray => ({ data: new Float32Array(W * H).fill(100), w: W, h: H });

/** Points away from the edges by `margin`, so a shifted copy still sees the same content. */
const inner = (pts: Pt[], margin: number) =>
  pts.filter((p) => p.x >= margin && p.y >= margin && p.x <= W - 1 - margin && p.y <= H - 1 - margin);

/** Share of tracks that are ok and land within `tol` px of the true shift. */
function accuracy(prev: Gray, next: Gray, pts: Pt[], dx: number, dy: number, tol: number) {
  const tracks = trackLK(prev, next, pts);
  const good = tracks.filter((t) => t.ok && Math.hypot(t.to.x - t.from.x - dx, t.to.y - t.from.y - dy) <= tol);
  return good.length / tracks.length;
}

describe('pyramid', () => {
  it('halves each level and stops before a side drops under 16', () => {
    const levels = pyramid(texture(), 6);
    expect(levels.map((l) => [l.w, l.h])).toEqual([[160, 120], [80, 60], [40, 30]]);
  });
});

describe('goodFeatures', () => {
  it('finds corners on a texture and respects max, minDistance and border', () => {
    const pts = goodFeatures(texture(), { max: 40, minDistance: 10, border: 8 });
    expect(pts.length).toBeGreaterThan(12);
    expect(pts.length).toBeLessThanOrEqual(40);
    for (const p of pts) {
      expect(p.x >= 8 && p.y >= 8 && p.x < W - 8 && p.y < H - 8).toBe(true);
      for (const q of pts) if (p !== q) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(10);
    }
  });

  it('finds the corners of a checkerboard and nothing on a flat image', () => {
    const data = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = ((x >> 4) + (y >> 4)) % 2 ? 200 : 50;
    const pts = goodFeatures({ data, w: W, h: H });
    expect(pts.length).toBeGreaterThan(10);
    for (const p of pts) {
      // every corner sits on a grid crossing (within the 5x5 window of a 16 px square's corner)
      expect(Math.min(p.x % 16, 16 - (p.x % 16))).toBeLessThanOrEqual(2);
      expect(Math.min(p.y % 16, 16 - (p.y % 16))).toBeLessThanOrEqual(2);
    }
    expect(goodFeatures(flatImage())).toEqual([]);
  });
});

describe('trackLK', () => {
  const prev = texture();
  const pts = inner(goodFeatures(prev), 16);

  it('recovers an integer and a sub-pixel shift', () => {
    expect(pts.length).toBeGreaterThan(12);
    expect(accuracy(prev, texture(3, -2), pts, 3, -2, 0.15)).toBeGreaterThan(0.8);
    expect(accuracy(prev, texture(1.5, 0.5), pts, 1.5, 0.5, 0.15)).toBeGreaterThan(0.8);
  });

  it('recovers a 12 px shift thanks to the pyramid', () => {
    const far = inner(pts, 20);
    expect(accuracy(prev, texture(12, 5), far, 12, 5, 0.2)).toBeGreaterThan(0.7);
  });

  it('loses points whose content disappears or leaves the image', () => {
    // The right half is covered by a flat surface in the next frame.
    const covered = texture(0, 0, (x) => x >= W / 2);
    const right = pts.filter((p) => p.x >= W / 2 + 8);
    expect(right.length).toBeGreaterThan(3);
    for (const t of trackLK(prev, covered, right)) expect(t.ok && t.error < 1).toBe(false);

    // Shifted far right, points near the right edge end up outside the image.
    const edge = goodFeatures(prev).filter((p) => p.x > W - 20);
    const moved = trackLK(prev, texture(25, 0), edge);
    expect(moved.filter((t) => t.from.x + 25 > W - 1).every((t) => !t.ok)).toBe(true);
  });

  it('tracks 60 points on 160x120 in a few ms', () => {
    const next = texture(2, 1);
    const all = goodFeatures(prev, { max: 60, minDistance: 4, quality: 0.01 });
    expect(all.length).toBe(60);
    trackLK(prev, next, all); // warm-up
    const runs = 20;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) trackLK(prev, next, all);
    const ms = (performance.now() - t0) / runs;
    console.log(`trackLK: ${all.length} points, ${ms.toFixed(2)} ms per frame pair`);
    expect(ms).toBeLessThan(20);
  });
});
