import { describe, expect, it } from 'vitest';
import type { Track } from './flow';
import { describeMotion, estimateCamera, MotionSummary, type MotionSample } from './motion';

const W = 160;
const H = 120;

function seeded(seed = 7) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** Grid of track start points over the frame, 12 x 9 = 108 tracks. */
function grid() {
  const pts: { x: number; y: number }[] = [];
  for (let y = 6; y < H; y += 12) for (let x = 6; x < W; x += 13) pts.push({ x, y });
  return pts;
}

/** Tracks moved by a camera similarity about the centre, plus optional extra per-point motion. */
function tracks(
  { dx = 0, dy = 0, deg = 0, scale = 1 } = {},
  extra: (p: { x: number; y: number }) => { x: number; y: number } = () => ({ x: 0, y: 0 }),
): Track[] {
  const a = scale * Math.cos((deg * Math.PI) / 180);
  const b = scale * Math.sin((deg * Math.PI) / 180);
  return grid().map((p) => {
    const ux = p.x - W / 2;
    const uy = p.y - H / 2;
    const e = extra(p);
    return { from: p, to: { x: a * ux - b * uy + W / 2 + dx + e.x, y: b * ux + a * uy + H / 2 + dy + e.y }, ok: true, error: 0 };
  });
}

const inPatch = (p: { x: number; y: number }) => p.x < 60 && p.y < 60;

describe('estimateCamera', () => {
  it('recovers a pure translation', () => {
    const t = tracks({ dx: 4, dy: -2 });
    const m = estimateCamera(t, { rng: seeded() })!;
    expect(Math.abs(m.dy + 2)).toBeLessThan(0.05);
    expect(Math.abs(m.dx - 4)).toBeLessThan(0.05);
    expect(m.scale).toBeCloseTo(1, 4);
    expect(m.angle).toBeCloseTo(0, 4);
    expect(m.inliers).toBe(t.length);
    const s = describeMotion(t, m, W, H);
    expect(s.local).toBe(0);
    expect(s.camera).toBeCloseTo(Math.hypot(4, 2), 2);
  });

  it('recovers a rotation about the centre with a small zoom', () => {
    const t = tracks({ deg: 3, scale: 1.02 });
    const m = estimateCamera(t, { rng: seeded() })!;
    expect(m.angle).toBeCloseTo((3 * Math.PI) / 180, 4);
    expect(m.scale).toBeCloseTo(1.02, 4);
    const s = describeMotion(t, m, W, H);
    expect(s.camera).toBeLessThan(0.05);
    expect(s.local).toBe(0);
  });

  it('finds the camera under a moving patch and reports the patch', () => {
    const t = tracks({ dx: 3, dy: 1 }, (p) => (inPatch(p) ? { x: 5, y: 0 } : { x: 0, y: 0 }));
    const share = grid().filter(inPatch).length / t.length;
    expect(share).toBeCloseTo(0.25, 1);
    const m = estimateCamera(t, { rng: seeded() })!;
    expect(m.dx).toBeCloseTo(3, 2);
    expect(m.dy).toBeCloseTo(1, 2);
    const s = describeMotion(t, m, W, H);
    expect(s.local).toBeCloseTo(share, 5);
    expect(s.speed).toBeCloseTo(5, 2);
    expect(s.direction!.x).toBeCloseTo(1, 3);
    expect(s.region!.x1).toBeLessThan(0.5);
    expect(s.region!.y1).toBeLessThan(0.6);
  });

  it('keeps a static camera when one patch moves', () => {
    const patch = (p: { x: number; y: number }) => p.x < 70 && p.y < 70;
    const t = tracks({}, (p) => (patch(p) ? { x: 0, y: -4 } : { x: 0, y: 0 }));
    const share = grid().filter(patch).length / t.length;
    expect(share).toBeCloseTo(0.3, 1);
    const m = estimateCamera(t, { rng: seeded() })!;
    expect(Math.abs(m.dx) + Math.abs(m.dy)).toBeLessThan(0.01);
    expect(m.scale).toBeCloseTo(1, 4);
    const s = describeMotion(t, m, W, H);
    expect(s.camera).toBeLessThan(0.01);
    expect(s.local).toBeCloseTo(share, 5);
    expect(s.direction!.y).toBeCloseTo(-1, 3);
  });

  it('returns the identity when nothing dominates', () => {
    const r = seeded(3);
    const noisy = tracks({}, () => ({ x: (r() - 0.5) * 20, y: (r() - 0.5) * 20 }));
    const m = estimateCamera(noisy, { rng: seeded() })!;
    expect(m).toMatchObject({ dx: 0, dy: 0, scale: 1, angle: 0, total: noisy.length });
    const expected = noisy.filter((x) => Math.hypot(x.to.x - x.from.x, x.to.y - x.from.y) <= 1).length;
    expect(m.inliers).toBe(expected);
    expect(m.inliers).toBeLessThan(noisy.length / 2);
  });

  it('needs 3 ok tracks; lost tracks are counted', () => {
    const t = tracks({ dx: 1 }).slice(0, 4);
    t[0]!.ok = false;
    t[1]!.ok = false;
    expect(estimateCamera(t)).toBeNull();
    const s = describeMotion(t, null, W, H);
    expect(s.lost).toBe(0.5);
    expect(s.camera).toBe(0);
    expect(describeMotion([], null, W, H)).toMatchObject({ local: 0, lost: 0 });
  });

  it('is deterministic with the default rng', () => {
    const t = tracks({ dx: 2 }, (p) => (inPatch(p) ? { x: 6, y: 6 } : { x: 0, y: 0 }));
    expect(estimateCamera(t)).toEqual(estimateCamera(t));
  });
});

describe('MotionSummary', () => {
  const sample = (x: number, local = 0.3, camera = 0.5): MotionSample => ({
    camera,
    local,
    speed: 2,
    direction: { x, y: 0 },
    region: { x0: 0.1 + x * 0.05, y0: 0.2, x1: 0.3 + x * 0.05, y1: 0.4 },
    lost: 0,
  });

  it('counts reversals, active time, path and region', () => {
    const m = new MotionSummary();
    m.add(sample(1), 1000);
    m.add(sample(-1), 1100);
    m.add(sample(1), 1200);
    m.add({ ...sample(-1, 0), direction: null, region: null, speed: 0 }, 1300); // idle
    m.add(sample(-1), 1450);
    const s = m.summary();
    expect(s.reversals).toBe(3);
    expect(s.activeMs).toBe(100 + 100 + 150);
    expect(s.path).toBe(8);
    expect(s.net.x).toBeCloseTo(0);
    expect(s.cameraPath).toBeCloseTo(2.5);
    expect(s.region).toEqual({ x0: 0.05, y0: 0.2, x1: 0.35, y1: 0.4 });
  });

  it('reset clears everything', () => {
    const m = new MotionSummary();
    m.add(sample(1), 0);
    m.add(sample(-1), 50);
    m.reset();
    m.add(sample(1), 500);
    expect(m.summary()).toEqual({ activeMs: 0, path: 2, net: { x: 2, y: 0 }, reversals: 0, region: sample(1).region, cameraPath: 0.5 });
  });
});
