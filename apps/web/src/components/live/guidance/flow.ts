/**
 * Sparse optical flow on small grey frames (about 160x120), for measuring movement between two camera
 * samples without a model or network call.
 *
 * - `goodFeatures` picks well-textured points (Shi–Tomasi corners) worth following.
 * - `trackLK` follows them into the next frame with pyramidal Lucas–Kanade, then tracks back again:
 *   a point that does not return to where it started (occluded, flat, ambiguous) is marked lost.
 */
export interface Gray { data: Float32Array; w: number; h: number } // row-major grey 0–255
export interface Pt { x: number; y: number } // pixel coords in Gray
export interface Track { from: Pt; to: Pt; ok: boolean; error: number } // error = forward-backward distance (px), Infinity when lost

/** Smallest side a pyramid level may have. */
const MIN_SIDE = 16;
/** Smallest mean structure-tensor eigenvalue (per window pixel) a window needs to be trackable. */
const MIN_EIG = 0.05;

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Blur with the [1 4 6 4 1]/16 kernel (borders clamped) and keep every second pixel. */
function downsample(img: Gray): Gray {
  const { data, w, h } = img;
  const tmp = new Float32Array(w * h);
  const k = [1, 4, 6, 4, 1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -2; i <= 2; i++) s += k[i + 2]! * data[y * w + clamp(x + i, 0, w - 1)]!;
      tmp[y * w + x] = s / 16;
    }
  const nw = w >> 1;
  const nh = h >> 1;
  const out = new Float32Array(nw * nh);
  for (let y = 0; y < nh; y++)
    for (let x = 0; x < nw; x++) {
      let s = 0;
      for (let i = -2; i <= 2; i++) s += k[i + 2]! * tmp[clamp(2 * y + i, 0, h - 1) * w + 2 * x]!;
      out[y * nw + x] = s / 16;
    }
  return { data: out, w: nw, h: nh };
}

/** Image pyramid: level 0 = input, each next level blurred and halved (stop when a side < 16). */
export function pyramid(img: Gray, levels: number): Gray[] {
  const out = [img];
  while (out.length < levels) {
    const last = out[out.length - 1]!;
    if (last.w >> 1 < MIN_SIDE || last.h >> 1 < MIN_SIDE) break;
    out.push(downsample(last));
  }
  return out;
}

/** Central-difference gradients (zero on the outer border). */
function gradients({ data, w, h }: Gray): { gx: Float32Array; gy: Float32Array } {
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      gx[i] = (data[i + 1]! - data[i - 1]!) / 2;
      gy[i] = (data[i + w]! - data[i - w]!) / 2;
    }
  return { gx, gy };
}

/** Smaller eigenvalue of the symmetric 2x2 matrix [a b; b c]. */
const minEig = (a: number, b: number, c: number) => (a + c) / 2 - Math.sqrt(((a - c) / 2) ** 2 + b * b);

/** Shi–Tomasi corners: min eigenvalue of the 2x2 gradient structure tensor (Sobel or central differences, 5x5 or 3x3 window), keep ≥ quality × best, non-max suppression with minDistance, skip a border, strongest first, at most max. */
export function goodFeatures(
  img: Gray,
  { max = 60, minDistance = 8, quality = 0.05, border = 6 }: { max?: number; minDistance?: number; quality?: number; border?: number } = {},
): Pt[] {
  const { w, h } = img;
  const { gx, gy } = gradients(img);
  const score = new Float32Array(w * h);
  const b = Math.max(border, 3); // the 5x5 window and the gradients need 3 px
  let best = 0;
  for (let y = b; y < h - b; y++)
    for (let x = b; x < w - b; x++) {
      let sxx = 0, sxy = 0, syy = 0;
      for (let j = -2; j <= 2; j++)
        for (let i = -2; i <= 2; i++) {
          const k = (y + j) * w + x + i;
          sxx += gx[k]! * gx[k]!;
          sxy += gx[k]! * gy[k]!;
          syy += gy[k]! * gy[k]!;
        }
      const s = minEig(sxx, sxy, syy);
      score[y * w + x] = s;
      if (s > best) best = s;
    }
  if (best < MIN_EIG * 25) return [];

  // Candidates: local maxima above the quality threshold, strongest first.
  const cands: { x: number; y: number; s: number }[] = [];
  for (let y = b; y < h - b; y++)
    for (let x = b; x < w - b; x++) {
      const s = score[y * w + x]!;
      if (s < quality * best) continue;
      let peak = true;
      for (let j = -1; j <= 1 && peak; j++)
        for (let i = -1; i <= 1; i++) if (score[(y + j) * w + x + i]! > s) peak = false;
      if (peak) cands.push({ x, y, s });
    }
  cands.sort((p, q) => q.s - p.s);

  const out: Pt[] = [];
  const d2 = minDistance * minDistance;
  for (const c of cands) {
    if (out.length >= max) break;
    if (out.every((p) => (p.x - c.x) ** 2 + (p.y - c.y) ** 2 >= d2)) out.push({ x: c.x, y: c.y });
  }
  return out;
}

/**
 * Bilinear samples of the (2r+1)² window centred at (cx, cy), written to out row by row. All window
 * pixels share one sub-pixel offset, so the weights are computed once; edges are clamped.
 */
function patch(data: Float32Array, w: number, h: number, cx: number, cy: number, r: number, out: Float32Array) {
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const fx = cx - x0;
  const fy = cy - y0;
  const w00 = (1 - fx) * (1 - fy), w01 = fx * (1 - fy), w10 = (1 - fx) * fy, w11 = fx * fy;
  let k = 0;
  for (let j = -r; j <= r; j++) {
    const r0 = clamp(y0 + j, 0, h - 1) * w;
    const r1 = clamp(y0 + j + 1, 0, h - 1) * w;
    for (let i = -r; i <= r; i++, k++) {
      const c0 = clamp(x0 + i, 0, w - 1);
      const c1 = clamp(x0 + i + 1, 0, w - 1);
      out[k] = w00 * data[r0 + c0]! + w01 * data[r0 + c1]! + w10 * data[r1 + c0]! + w11 * data[r1 + c1]!;
    }
  }
}

interface Level extends Gray { gx: Float32Array; gy: Float32Array }
type LKOpts = { radius: number; iterations: number; epsilon: number };

const withGradients = (levels: Gray[]): Level[] => levels.map((l) => ({ ...l, ...gradients(l) }));

/** Track one point from pyramid a into pyramid b; null when the window is flat or the solve diverges. */
function trackPoint(a: Level[], b: Level[], p: Pt, { radius, iterations, epsilon }: LKOpts): Pt | null {
  const n = (2 * radius + 1) ** 2;
  const tI = new Float32Array(n);
  const tX = new Float32Array(n);
  const tY = new Float32Array(n);
  const J = new Float32Array(n);
  let gx = 0, gy = 0; // guess carried down the pyramid, in current-level pixels
  for (let L = a.length - 1; L >= 0; L--) {
    const A = a[L]!;
    const B = b[L]!;
    const px = p.x / (1 << L);
    const py = p.y / (1 << L);
    // Template window and its structure tensor.
    patch(A.data, A.w, A.h, px, py, radius, tI);
    patch(A.gx, A.w, A.h, px, py, radius, tX);
    patch(A.gy, A.w, A.h, px, py, radius, tY);
    let sxx = 0, sxy = 0, syy = 0;
    for (let k = 0; k < n; k++) {
      sxx += tX[k]! * tX[k]!;
      sxy += tX[k]! * tY[k]!;
      syy += tY[k]! * tY[k]!;
    }
    const det = sxx * syy - sxy * sxy;
    if (minEig(sxx, sxy, syy) / n < MIN_EIG || det <= 0) return null;
    let dx = 0, dy = 0, step = Infinity;
    for (let it = 0; it < iterations && step >= epsilon; it++) {
      patch(B.data, B.w, B.h, px + gx + dx, py + gy + dy, radius, J);
      let bx = 0, by = 0;
      for (let k = 0; k < n; k++) {
        const e = tI[k]! - J[k]!;
        bx += e * tX[k]!;
        by += e * tY[k]!;
      }
      const ux = (syy * bx - sxy * by) / det;
      const uy = (sxx * by - sxy * bx) / det;
      dx += ux;
      dy += uy;
      step = Math.hypot(ux, uy);
    }
    if (!Number.isFinite(dx + dy) || step > 0.5) return null; // diverged or still oscillating
    gx += dx;
    gy += dy;
    if (L > 0) {
      gx *= 2;
      gy *= 2;
    }
  }
  return { x: p.x + gx, y: p.y + gy };
}

const inside = (p: Pt, img: Gray) => p.x >= 0 && p.y >= 0 && p.x <= img.w - 1 && p.y <= img.h - 1;

/** Pyramidal Lucas–Kanade (iterative, bilinear sampling), tracked forward prev→next then backward; ok when inside the image, converged, and forward-backward error ≤ fbMax. Prebuilt pyramids may be passed instead of frames. */
export function trackLK(
  prev: Gray | Gray[],
  next: Gray | Gray[],
  points: Pt[],
  { levels = 3, radius = 3, iterations = 10, epsilon = 0.01, fbMax = 1 }: { levels?: number; radius?: number; iterations?: number; epsilon?: number; fbMax?: number } = {},
): Track[] {
  const pa = Array.isArray(prev) ? prev : pyramid(prev, levels);
  const pb = Array.isArray(next) ? next : pyramid(next, levels);
  const depth = Math.min(pa.length, pb.length);
  const a = withGradients(pa.slice(0, depth));
  const b = withGradients(pb.slice(0, depth));
  const opts = { radius, iterations, epsilon };
  return points.map((from) => {
    const to = trackPoint(a, b, from, opts);
    if (!to || !inside(to, b[0]!)) return { from, to: to ?? from, ok: false, error: Infinity };
    const back = trackPoint(b, a, to, opts);
    const error = back ? Math.hypot(back.x - from.x, back.y - from.y) : Infinity;
    return { from, to, ok: error <= fbMax, error };
  });
}
