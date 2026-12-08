/**
 * Frame-change detection for the live heartbeat, on small grey thumbnails (no network, no model).
 *
 * - `motion` (plain mean difference) tells if the picture is moving, so a frame is only judged once
 *   the hand holds still.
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

const mean = (t: Thumb) => t.reduce((s, v) => s + v, 0) / t.length;

/**
 * Share of pixels that changed strongly between two still frames, after the best small shift. `center`
 * (EXPERIMENT, signals.ts) is a known camera drift in thumbnail pixels: the search is centred on it, and
 * a drift too large to compare counts as a full change.
 */
export function changedShare(
  a: Thumb,
  b: Thumb,
  w = THUMB_W,
  h = THUMB_H,
  maxShift = MAX_SHIFT,
  center: { dx: number; dy: number } = { dx: 0, dy: 0 },
): number {
  const cx = Math.round(center.dx);
  const cy = Math.round(center.dy);
  const m = maxShift + Math.max(Math.abs(cx), Math.abs(cy));
  if (4 * m >= Math.min(w, h)) return 1;
  const offset = mean(b) - mean(a);
  const area = (w - 2 * m) * (h - 2 * m);
  let best = Infinity;
  for (let dy = cy - maxShift; dy <= cy + maxShift; dy++) {
    for (let dx = cx - maxShift; dx <= cx + maxShift; dx++) {
      let changed = 0;
      for (let y = m; y < h - m && changed < best; y++) {
        for (let x = m; x < w - m; x++) {
          const d = b[(y + dy) * w + x + dx]! - a[y * w + x]! - offset;
          if (d > STRONG_PIXEL || d < -STRONG_PIXEL) changed++;
        }
      }
      best = Math.min(best, changed);
    }
  }
  return best / area;
}

/**
 * EXPERIMENT (signals.ts): change share while the camera's movement is known (a flow source measured
 * every move since the observed frame). The frames are aligned on that drift (±1 px search), and a pixel
 * counts only if none of its 3×3 neighbours in the other frame matches it, in both directions (a part
 * added or removed). Measured on recorded clips, most false changes after a camera move are edges off by
 * a sub-pixel amount; this tolerance removes them. A part that appeared, disappeared or moved by more than
 * about one thumbnail pixel (1.5% of the width) has no matching neighbour, so it still counts. A drift too
 * large to compare counts as a full change.
 */
export function alignedChangedShare(a: Thumb, b: Thumb, center: { dx: number; dy: number }, w = THUMB_W, h = THUMB_H): number {
  const cx = Math.round(center.dx);
  const cy = Math.round(center.dy);
  const m = 2 + Math.max(Math.abs(cx), Math.abs(cy));
  if (4 * m >= Math.min(w, h)) return 1;
  const offset = mean(b) - mean(a);
  const area = (w - 2 * m) * (h - 2 * m);
  /** No 3×3 neighbour of `to` at (x+sx, y+sy) is within STRONG_PIXEL of `v`. */
  const unmatched = (to: Thumb, x: number, y: number, v: number) => {
    for (let ny = -1; ny <= 1; ny++)
      for (let nx = -1; nx <= 1; nx++) if (Math.abs(to[(y + ny) * w + x + nx]! - v) <= STRONG_PIXEL) return false;
    return true;
  };
  let best = Infinity;
  for (let sy = cy - 1; sy <= cy + 1; sy++) {
    for (let sx = cx - 1; sx <= cx + 1; sx++) {
      let changed = 0;
      for (let y = m; y < h - m && changed < best; y++) {
        for (let x = m; x < w - m; x++) {
          const va = a[y * w + x]! + offset;
          const vb = b[(y + sy) * w + x + sx]! - offset;
          if (unmatched(b, x + sx, y + sy, va) || unmatched(a, x, y, vb)) changed++;
        }
      }
      best = Math.min(best, changed);
    }
  }
  return best / area;
}
