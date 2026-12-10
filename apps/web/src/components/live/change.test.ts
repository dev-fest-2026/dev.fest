import { describe, expect, it } from 'vitest';
import { changedShare, localMotion, motion, THUMB_H, THUMB_W, tolerantChangedShare } from './change';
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

  it('the tolerant test still sees one small part added, removed or swapped', () => {
    const tol = (a: Float32Array, b: Float32Array) => tolerantChangedShare(a, b) > DEFAULT_LOOK_SETTINGS.changeShare;
    expect(tol(scene([0]), scene([0, 1]))).toBe(true); // a part added
    expect(tol(scene([0, 1, 2]), scene([0, 2]))).toBe(true); // removed
    expect(tol(scene([0, 1]), scene([0, 2]))).toBe(true); // swapped
    expect(tol(scene([0, 1]), scene([0, 1, 2], { dx: 2, dy: 1, noise: 8, seed: 9 }))).toBe(true); // with drift and noise
    expect(tol(scene([0, 1]), scene([0, 1], { dx: -3, dy: 2, noise: 8, seed: 3 }))).toBe(false);
    expect(tol(scene([0, 1]), scene([0, 1], { light: 20, noise: 6, seed: 5 }))).toBe(false);
    // The edge residue it removes is measured on real frames (PERCEPTION-EVALUATION.md, I2).
  });

  it('motion is high while the scene moves, low when only noise differs', () => {
    // Between two samples 0.4 s apart a moving hand or tool shifts several thumbnail pixels.
    const level = DEFAULT_LOOK_SETTINGS.motionLevel;
    expect(motion(scene([0]), scene([0], { dx: 6, dy: 2 }))).toBeGreaterThan(level);
    expect(motion(scene([0]), scene([0], { noise: 6, seed: 4 }))).toBeLessThan(level);
  });

  it('local motion sees one finger moving that the mean difference averages away', () => {
    const level = DEFAULT_LOOK_SETTINGS.motionLevel;
    const share = DEFAULT_LOOK_SETTINGS.motionShare;
    // A finger rising between two samples: 5×20 px in the thumbnail (fingers in clips 1–2 change
    // 4–15% of the picture between samples). Below ~3% (a far or thin part) it does not count as
    // movement: the look may then come mid-action, as before, but it is never skipped.
    const finger = scene([0]);
    for (let y = 4; y < 24; y++) for (let x = 40; x < 45; x++) finger[y * THUMB_W + x] = 60;
    expect(motion(scene([0]), finger)).toBeLessThan(level);
    expect(localMotion(scene([0]), finger)).toBeGreaterThan(share);
    expect(localMotion(scene([0]), scene([0, 1]))).toBeLessThan(share); // 3×14 px part: too small
    // Noise, light and 1 px tremor are not movement.
    expect(localMotion(scene([0, 1]), scene([0, 1], { noise: 8, seed: 3 }))).toBeLessThanOrEqual(share);
    expect(localMotion(scene([0, 1]), scene([0, 1], { dx: 1, dy: 1, noise: 8, seed: 6 }))).toBeLessThanOrEqual(share);
    expect(localMotion(scene([0, 1]), scene([0, 1], { light: 20, noise: 6, seed: 5 }))).toBeLessThanOrEqual(share);
    expect(localMotion(scene([0, 1]), scene([0, 1], { dx: 1, dy: -1 }))).toBeLessThanOrEqual(share);
  });
});
