import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideReferenceCrop, projectPoint } from './reference-roi.mjs';

const board = [
  [50, 50],
  [950, 50],
  [950, 950],
  [50, 950],
];
const shape = {
  width: 640,
  height: 640,
  nativeWidth: 1280,
  nativeHeight: 1280,
};
const box = [365, 365, 390, 390];
const from = [80, 220, 360, 540].flatMap((x) =>
  [80, 220, 360, 540].map((y) => [x, y]),
);
const matches = from.map((p) => ({ from: p, to: [p[0] + 10, p[1] + 15] }));
const input = {
  reference: shape,
  query: shape,
  matrix: [1, 0, 10, 0, 1, 15, 0, 0, 1],
  inverse: [1, 0, -10, 0, 1, -15, 0, 0, 1],
  matches,
  mask: matches.map(() => 1),
  board,
  box,
  target: 'R7',
};

test('projects a reference-only footprint using distributed board landmarks', () => {
  const r = decideReferenceCrop(input);
  assert.equal(r.inliers, 16);
  assert.equal(r.medianErrorPx, 0);
  assert.deepEqual(r.crop, { left: 375, top: 385, width: 256, height: 256 });
});

test('projects the annotated board-plane point separately from the crop center', () => {
  const result = decideReferenceCrop({ ...input, boardPoint: [400, 350] });
  assert.deepEqual(result.crop, decideReferenceCrop(input).crop);
  assert.deepEqual(result.projectedPoint, [373.4375, 415.625]);
  assert.equal(decideReferenceCrop({ ...input, boardPoint: [15, 350] }).projectedPoint, undefined);
});

test('rejects local-only support and weak agreement', () => {
  assert.match(
    decideReferenceCrop({ ...input, matches: matches.map(() => matches[0]) })
      .reason,
    /cover too little/,
  );
  assert.match(
    decideReferenceCrop({
      ...input,
      mask: matches.map((_, i) => (i < 6 ? 1 : 0)),
    }).reason,
    /few consistent/,
  );
});

test('rejects mirrored geometry and viewport-clipped footprints', () => {
  const mirror = [-1, 0, 640, 0, 1, 0, 0, 0, 1];
  assert.match(
    decideReferenceCrop({
      ...input,
      matrix: mirror,
      inverse: mirror,
      matches: from.map((p) => ({ from: p, to: projectPoint(mirror, p) })),
    }).reason,
    /Implausible board/,
  );
  assert.match(
    decideReferenceCrop({ ...input, box: [950, 950, 995, 995] }).reason,
    /outside the reference board/,
  );
  assert.match(
    decideReferenceCrop({
      ...input,
      board: [
        [0, 0],
        [1000, 0],
        [1000, 1000],
        [0, 1000],
      ],
      box: [950, 950, 995, 995],
    }).reason,
    /outside the current image/,
  );
  assert.match(
    decideReferenceCrop({ ...input, matrix: [1, 0, 0, 0, 1, 0, 1, 0, -320] })
      .reason,
    /horizon/,
  );
  assert.equal(projectPoint([0, 0, 0, 0, 0, 0, 0, 0, 0], [1, 1]), null);
});
