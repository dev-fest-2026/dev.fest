/**
 * Frame-change detection for the live heartbeat, on small grey thumbnails (no network, no model).
 *
 * - `motion` (plain mean difference) and `localMotion` (share of strongly changed pixels between
 *   samples) tell if the picture is moving, so a frame is only judged once the hand holds still. The
 *   mean alone misses one finger moving: it changes ~1% of the picture.
 * - `changedShare` tells if the still picture differs from the last observed one in a way worth a
 *   model call. It ignores what drift and light cause: the frames are compared at the best small
 *   shift (hand or camera moved a little) with their overall brightness evened out (auto-exposure),
 *   and only strong pixel changes count. A finger raised or lowered is a strong change in one place,
 *   so it still counts.
 */
export const THUMB_W = 64;
export const THUMB_H = 48;
/** Largest drift ignored, in thumbnail pixels (about 5% of the frame). */
export const MAX_SHIFT = 3;
/** Grey-level change (0–255) that counts as a real change for one pixel. */
export const STRONG_PIXEL = 30;

export type Thumb = Float32Array;

/** Mean absolute difference: high while something moves. */
export function motion(a: Thumb, b: Thumb): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
  return sum / a.length;
}

/**
 * Share of pixels that changed strongly between two consecutive samples, tolerating 1 px of camera
 * tremor. Catches a small local movement (one finger) that the mean difference averages away.
 */
export function localMotion(a: Thumb, b: Thumb): number {
  return changedShare(a, b, THUMB_W, THUMB_H, 1);
}

const mean = (t: Thumb) => t.reduce((s, v) => s + v, 0) / t.length;

/** Share of pixels that changed strongly between two still frames, after the best small shift. */
export function changedShare(a: Thumb, b: Thumb, w = THUMB_W, h = THUMB_H, maxShift = MAX_SHIFT): number {
  const offset = mean(b) - mean(a);
  const area = (w - 2 * maxShift) * (h - 2 * maxShift);
  let best = Infinity;
  for (let dy = -maxShift; dy <= maxShift; dy++) {
    for (let dx = -maxShift; dx <= maxShift; dx++) {
      let changed = 0;
      for (let y = maxShift; y < h - maxShift && changed < best; y++) {
        for (let x = maxShift; x < w - maxShift; x++) {
          const d = b[(y + dy) * w + x + dx]! - a[y * w + x]! - offset;
          if (d > STRONG_PIXEL || d < -STRONG_PIXEL) changed++;
        }
      }
      best = Math.min(best, changed);
    }
  }
  return best / area;
}
