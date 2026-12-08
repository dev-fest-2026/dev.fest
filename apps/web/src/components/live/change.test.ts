import { describe, expect, it } from 'vitest';
import { alignedChangedShare, changedShare, motion, THUMB_H, THUMB_W } from './change';
import { DEFAULT_LOOK_SETTINGS } from './schedule';

// Synthetic scene: a dark object on a light background with thin parts on top (fingers, screws, a
// cable): what matters is a small, strong local change against drift, light and noise.
function scene(parts: number[], { dx = 0, dy = 0, light = 0, noise = 0, seed = 1 } = {}) {
  const t = new Float32Array(THUMB_W * THUMB_H);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  for (let y = 0; y < THUMB_H; y++)
    for (let x = 0; x < THUMB_W; x++) {
      const X = x - dx;
      const Y = y - dy;
      const body = X >= 20 && X < 46 && Y >= 26 && Y < 44;
      const part = parts.some((i) => X >= 22 + i * 5 && X < 25 + i * 5 && Y >= 12 && Y < 26);
      t[y * THUMB_W + x] = (body || part ? 60 : 180) + light + noise * rnd();
    }
  return t;
}
const changed = (a: Float32Array, b: Float32Array) => changedShare(a, b) > DEFAULT_LOOK_SETTINGS.changeShare;

describe('changedShare (is a new state worth a look?)', () => {
  it('ignores sensor noise, drift of up to 3 px and auto-exposure', () => {
    expect(changed(scene([0]), scene([0], { noise: 10, seed: 7 }))).toBe(false);
    expect(changed(scene([0, 1]), scene([0, 1], { dx: 2, dy: -1, noise: 8, seed: 3 }))).toBe(false);
    expect(changed(scene([0, 1]), scene([0, 1], { dx: -3, dy: 2 }))).toBe(false);
    expect(changed(scene([0, 1]), scene([0, 1], { light: 20, noise: 6, seed: 5 }))).toBe(false);
  });

  it('sees one small part added, removed or swapped, also with drift and noise', () => {
    expect(changed(scene([0]), scene([0, 1]))).toBe(true);
    expect(changed(scene([0, 1, 2]), scene([0, 2]))).toBe(true);
    expect(changed(scene([0, 1]), scene([0, 2]))).toBe(true);
    expect(changed(scene([0, 1]), scene([0, 1, 2], { dx: 2, dy: 1, noise: 8, seed: 9 }))).toBe(true);
  });

  it('EXPERIMENT: a known camera drift beyond 3 px is compensated, a real change still counts', () => {
    const drift = { dx: 7, dy: -4 };
    const moved = scene([0, 1], drift);
    expect(changed(scene([0, 1]), moved)).toBe(true); // without the drift: looks like a new state
    expect(changedShare(scene([0, 1]), moved, THUMB_W, THUMB_H, 3, drift)).toBeLessThanOrEqual(DEFAULT_LOOK_SETTINGS.changeShare);
    expect(changedShare(scene([0, 1]), scene([0], drift), THUMB_W, THUMB_H, 3, drift)).toBeGreaterThan(DEFAULT_LOOK_SETTINGS.changeShare);
    expect(changedShare(scene([0]), scene([0]), THUMB_W, THUMB_H, 3, { dx: 20, dy: 0 })).toBe(1); // too far to compare
  });

  it('motion is high while the scene moves, low when only noise differs', () => {
    // Between two samples 0.4 s apart a moving hand or tool shifts several thumbnail pixels.
    const level = DEFAULT_LOOK_SETTINGS.motionLevel;
    expect(motion(scene([0]), scene([0], { dx: 6, dy: 2 }))).toBeGreaterThan(level);
    expect(motion(scene([0]), scene([0], { noise: 6, seed: 4 }))).toBeLessThan(level);
  });
});

describe('EXPERIMENT: alignedChangedShare (camera movement known)', () => {
  const T = DEFAULT_LOOK_SETTINGS.changeShare;
  type Block = { x: number; y: number; w: number; h: number; v?: number };
  // A desk with sharp-edged items (blocks of 4–7 px, grey 90–170), seen by a camera moved by a
  // fractional (dx, dy) and zoomed slightly. Rendered at 4× and averaged, as a sensor does, so edges
  // land between pixels. `parts` are dark items placed on the desk.
  function desk({ dx = 0, dy = 0, zoom = 1, parts = [] as Block[] } = {}) {
    const t = new Float32Array(THUMB_W * THUMB_H);
    const at = (X: number, Y: number) => {
      for (const p of parts) if (X >= p.x && X < p.x + p.w && Y >= p.y && Y < p.y + p.h) return p.v ?? 20;
      const cx = Math.floor(X / 6), cy = Math.floor(Y / 5);
      return 90 + (((cx * 7 + cy * 13) % 5) * 20);
    };
    for (let y = 0; y < THUMB_H; y++)
      for (let x = 0; x < THUMB_W; x++) {
        let sum = 0;
        for (let j = 0; j < 4; j++)
          for (let i = 0; i < 4; i++) {
            const X = (x + (i + 0.5) / 4 - THUMB_W / 2) / zoom + THUMB_W / 2 - dx;
            const Y = (y + (j + 0.5) / 4 - THUMB_H / 2) / zoom + THUMB_H / 2 - dy;
            sum += at(X, Y);
          }
        t[y * THUMB_W + x] = sum / 16;
      }
    return t;
  }
  const part: Block = { x: 30, y: 20, w: 3, h: 6 };
  const move = { dx: 5.4, dy: -1.6, zoom: 1.015 };
  const drift = { dx: 5.4, dy: -1.6 };

  it('the bug: a sub-pixel camera move fails the plain test; the aligned test sees no change', () => {
    expect(changedShare(desk(), desk(move), undefined, undefined, undefined, drift)).toBeGreaterThan(T);
    expect(alignedChangedShare(desk(), desk(move), drift)).toBeLessThanOrEqual(T);
    expect(alignedChangedShare(desk(), desk({ dx: 0.5, dy: 0.4 }), { dx: 0, dy: 0 })).toBeLessThanOrEqual(T);
  });

  it('a small part that appeared or disappeared during the camera move still counts', () => {
    expect(alignedChangedShare(desk(), desk({ ...move, parts: [part] }), drift)).toBeGreaterThan(T);
    expect(alignedChangedShare(desk({ parts: [part] }), desk(move), drift)).toBeGreaterThan(T);
  });

  it('a small part that moved by 3 px still counts, with or without a camera move', () => {
    const moved = { ...part, x: 33 };
    expect(alignedChangedShare(desk({ parts: [part] }), desk({ parts: [moved] }), { dx: 0, dy: 0 })).toBeGreaterThan(T);
    expect(alignedChangedShare(desk({ parts: [part] }), desk({ ...move, parts: [moved] }), drift)).toBeGreaterThan(T);
  });

  it('a part that changed colour (a state change, not a shape change) still counts', () => {
    const big: Block = { x: 24, y: 16, w: 8, h: 8, v: 30 };
    expect(alignedChangedShare(desk({ parts: [big] }), desk({ ...move, parts: [{ ...big, v: 220 }] }), drift)).toBeGreaterThan(T);
  });

  it('a drift too large to compare is a full change', () => {
    expect(alignedChangedShare(desk(), desk({ dx: 12 }), { dx: 12, dy: 0 })).toBe(1);
  });
});
