import { proposeNativeCrop } from './vision-roi.mjs';

export function projectPoint(matrix, [x, y]) {
  const [a, b, c, d, e, f, g, h, i] = matrix;
  const w = g * x + h * y + i;
  if (!Number.isFinite(w) || Math.abs(w) < 1e-8) return null;
  const p = [(a * x + b * y + c) / w, (d * x + e * y + f) / w];
  return p.every(Number.isFinite) ? p : null;
}

const boxCorners = ([y0, x0, y1, x1]) => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];
const atPixels = ([x, y], { width, height }) => [
  (x * width) / 1000,
  (y * height) / 1000,
];
const bounds = (points) => {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return [Math.min(...ys), Math.min(...xs), Math.max(...ys), Math.max(...xs)];
};
const signedArea = (p) =>
  p.reduce((sum, a, i) => {
    const b = p[(i + 1) % p.length];
    return sum + a[0] * b[1] - b[0] * a[1];
  }, 0) / 2;
function convex(p) {
  return p.every((a, i) => {
    const b = p[(i + 1) % p.length],
      c = p[(i + 2) % p.length];
    return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) > 0;
  });
}
const median = (x) => x.sort((a, b) => a - b)[Math.floor(x.length / 2)];
const normBox = (b, w, h) => b.map((v, i) => (v * 1000) / (i % 2 ? w : h));

/** A reference specifies only the board surface and named footprints. No query labels enter the proposal. */
export function decideReferenceCrop({
  reference,
  query,
  matrix,
  inverse,
  matches,
  mask,
  board,
  box,
  boardPoint,
  target,
}) {
  const inliers = matches.filter((_, i) => Boolean(mask[i]));
  const stats = { matches: matches.length, inliers: inliers.length };
  const reject = (reason) => ({ reason, ...stats, crop: null });
  if (inliers.length < 12 || inliers.length / matches.length < 0.45)
    return reject('Too few consistent matches');
  const polygon = board.map((p) => atPixels(p, reference));
  if (!convex(polygon)) return reject('Invalid reference board polygon');
  const cornerDepths = polygon.map(
    ([x, y]) => matrix[6] * x + matrix[7] * y + matrix[8],
  );
  if (
    !cornerDepths.every((w) => w > 1e-8) &&
    !cornerDepths.every((w) => w < -1e-8)
  )
    return reject('Projection horizon crosses the reference board');
  const corners = boxCorners(box).map((p) => atPixels(p, reference));
  const inside = ([x, y]) =>
    polygon.every(([ax, ay], i) => {
      const [bx, by] = polygon[(i + 1) % polygon.length];
      return (bx - ax) * (y - ay) - (by - ay) * (x - ax) >= 0;
    });
  if (!corners.every(inside))
    return reject('Footprint lies outside the reference board');
  const [by0, bx0, by1, bx1] = bounds(polygon);
  const quadrants = new Set(
    inliers.map(
      ({ from: [x, y] }) =>
        (x > (bx0 + bx1) / 2 ? 1 : 0) + (y > (by0 + by1) / 2 ? 2 : 0),
    ),
  );
  if (quadrants.size < 3)
    return reject('Matches cover too little of the board');
  const errors = inliers.map(({ from, to }) => {
    const a = projectPoint(matrix, from),
      b = projectPoint(inverse, to);
    return a && b
      ? (Math.hypot(a[0] - to[0], a[1] - to[1]) +
          Math.hypot(b[0] - from[0], b[1] - from[1])) /
          2
      : Infinity;
  });
  stats.medianErrorPx = median(errors);
  if (stats.medianErrorPx > 3) return reject('Reprojection error too high');
  const projectedBoard = polygon.map((p) => projectPoint(matrix, p));
  if (projectedBoard.some((p) => !p) || !convex(projectedBoard))
    return reject('Implausible board projection');
  const ratio = signedArea(projectedBoard) / (query.width * query.height);
  if (ratio < 0.08 || ratio > 3) return reject('Implausible board area');
  const center = [
    (corners[0][0] + corners[2][0]) / 2,
    (corners[0][1] + corners[2][1]) / 2,
  ];
  const distance = Math.min(
    ...inliers.map(({ from }) =>
      Math.hypot(from[0] - center[0], from[1] - center[1]),
    ),
  );
  if (distance > 0.2 * Math.hypot(bx1 - bx0, by1 - by0))
    return reject('Target is too far from any matched landmark');
  const mapped = corners.map((p) => projectPoint(matrix, p));
  if (mapped.some((p) => !p)) return reject('Invalid footprint projection');
  const projectedBox = normBox(bounds(mapped), query.width, query.height);
  if (projectedBox.some((v) => v < 0 || v > 1000))
    return reject('Footprint falls outside the current image');
  let projectedPoint;
  if (boardPoint) {
    const onPlane = atPixels(boardPoint, reference);
    const mappedPoint = inside(onPlane) ? projectPoint(matrix, onPlane) : null;
    if (mappedPoint) {
      const [x, y] = mappedPoint;
      if (x >= 0 && x <= query.width && y >= 0 && y <= query.height) {
        projectedPoint = [(y * 1000) / query.height, (x * 1000) / query.width];
      }
    }
  }
  const crop = proposeNativeCrop({
    width: query.nativeWidth,
    height: query.nativeHeight,
    target,
    objects: [{ label: target, presence: 'PRESENT', box2d: projectedBox }],
  });
  return crop
    ? { ...stats, crop, projectedBox, projectedBoard, ...(projectedPoint ? { projectedPoint } : {}) }
    : reject('Projected ROI is too large');
}

function maskReference(cv, mat, board, exclusions) {
  const mask = cv.Mat.zeros(mat.rows, mat.cols, cv.CV_8UC1);
  const points = cv.matFromArray(
    board.length,
    1,
    cv.CV_32SC2,
    board.flatMap((p) =>
      atPixels(p, { width: mat.cols, height: mat.rows }).map(Math.round),
    ),
  );
  try {
    cv.fillConvexPoly(mask, points, new cv.Scalar(255));
    for (const [y0, x0, y1, x1] of exclusions) {
      const [a, b] = [
        [x0 - 15, y0 - 15],
        [x1 + 15, y1 + 15],
      ].map((p) =>
        atPixels(p, { width: mat.cols, height: mat.rows }).map(Math.round),
      );
      cv.rectangle(
        mask,
        new cv.Point(...a),
        new cv.Point(...b),
        new cv.Scalar(0),
        -1,
      );
    }
    return mask;
  } catch (e) {
    mask.delete();
    throw e;
  } finally {
    points.delete();
  }
}

/** OpenCV.js is supplied by the isolated runner. No camera, service or SDK dependency. */
export function registerReference(cv, reference, query, annotation) {
  const owned = [];
  const keep = (value) => (owned.push(value), value);
  try {
    const describe = (source, mask) => {
      const mat = keep(
        cv.matFromArray(source.height, source.width, cv.CV_8UC1, source.pixels),
      );
      const keypoints = keep(new cv.KeyPointVector()),
        descriptors = keep(new cv.Mat());
      detector.detectAndCompute(mat, mask, keypoints, descriptors);
      return { keypoints, descriptors };
    };
    const detector = keep(new cv.AKAZE());
    const mask = keep(
      maskReference(
        cv,
        { cols: reference.width, rows: reference.height },
        annotation.board,
        Object.values(annotation.footprints),
      ),
    );
    const a = describe(reference, mask),
      b = describe(query, keep(new cv.Mat()));
    if (a.descriptors.rows < 2 || b.descriptors.rows < 2)
      return { matches: [], mask: [], reason: 'No image features' };
    const matcher = keep(new cv.BFMatcher(cv.NORM_HAMMING, false));
    const best = (src, dst) => {
      const groups = keep(new cv.DMatchVectorVector());
      matcher.knnMatch(src, dst, groups, 2);
      const accepted = new Map();
      for (let i = 0; i < groups.size(); i++) {
        const group = groups.get(i);
        try {
          if (group.size() >= 2) {
            const first = group.get(0),
              second = group.get(1);
            if (first.distance < 0.76 * second.distance)
              accepted.set(first.queryIdx, first.trainIdx);
          }
        } finally {
          group.delete();
        }
      }
      return accepted;
    };
    const forward = best(a.descriptors, b.descriptors),
      back = best(b.descriptors, a.descriptors);
    const point = (v, i) => {
      const k = v.get(i);
      return [k.pt.x, k.pt.y];
    };
    const matches = [...forward]
      .filter(([i, j]) => back.get(j) === i)
      .map(([i, j]) => ({
        from: point(a.keypoints, i),
        to: point(b.keypoints, j),
      }));
    return fitReferenceMatches(cv, matches, keep);
  } finally {
    for (const value of owned.reverse()) value.delete();
  }
}

function fitReferenceMatches(cv, matches, keep) {
  if (matches.length < 12)
    return { matches, mask: [], reason: 'Too few mutual feature matches' };
  const src = keep(
    cv.matFromArray(
      matches.length,
      1,
      cv.CV_32FC2,
      matches.flatMap((m) => m.from),
    ),
  );
  const dst = keep(
    cv.matFromArray(
      matches.length,
      1,
      cv.CV_32FC2,
      matches.flatMap((m) => m.to),
    ),
  );
  const inliers = keep(new cv.Mat());
  const matrix = keep(cv.findHomography(src, dst, cv.RANSAC, 3, inliers));
  if (matrix.empty()) return { matches, mask: [], reason: 'No homography' };
  const inverse = keep(new cv.Mat());
  if (!cv.invert(matrix, inverse))
    return { matches, mask: [], reason: 'Singular homography' };
  return {
    matches,
    mask: Array.from(inliers.data),
    matrix: Array.from(matrix.data64F),
    inverse: Array.from(inverse.data64F),
  };
}

/** Carry only accepted reference points through a forward/backward flow check on the current frame. */
export function trackReferenceMatches(cv, previous, query, prior) {
  const candidates = prior.matches.filter((_, index) => prior.mask[index]);
  const reject = (reason) => ({ matches: [], mask: [], reason });
  if (candidates.length < 12) return reject('Too few previous inliers');
  const owned = [];
  const keep = (value) => (owned.push(value), value);
  try {
    const previousImage = keep(
      cv.matFromArray(
        previous.height,
        previous.width,
        cv.CV_8UC1,
        previous.pixels,
      ),
    );
    const currentImage = keep(
      cv.matFromArray(query.height, query.width, cv.CV_8UC1, query.pixels),
    );
    const original = keep(
      cv.matFromArray(
        candidates.length,
        1,
        cv.CV_32FC2,
        candidates.flatMap((m) => m.to),
      ),
    );
    const moved = keep(new cv.Mat()),
      status = keep(new cv.Mat()),
      error = keep(new cv.Mat());
    const back = keep(new cv.Mat()),
      backStatus = keep(new cv.Mat()),
      backError = keep(new cv.Mat());
    cv.calcOpticalFlowPyrLK(
      previousImage,
      currentImage,
      original,
      moved,
      status,
      error,
    );
    cv.calcOpticalFlowPyrLK(
      currentImage,
      previousImage,
      moved,
      back,
      backStatus,
      backError,
    );
    const matches = [];
    for (const [i, { from, to }] of candidates.entries()) {
      if (!status.data[i] || !backStatus.data[i]) continue;
      const x = moved.data32F[2 * i],
        y = moved.data32F[2 * i + 1];
      const roundTrip = Math.hypot(
        back.data32F[2 * i] - to[0],
        back.data32F[2 * i + 1] - to[1],
      );
      if (
        roundTrip > 1.5 ||
        Math.hypot(x - to[0], y - to[1]) > 48 ||
        x < 0 ||
        y < 0 ||
        x >= query.width ||
        y >= query.height
      )
        continue;
      matches.push({ from, to: [x, y] });
    }
    if (matches.length < 0.65 * candidates.length)
      return reject('Tracking lost board support');
    return fitReferenceMatches(cv, matches, keep);
  } finally {
    for (const value of owned.reverse()) value.delete();
  }
}
