import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createReferenceSession,
  observeHybrid,
  planHybridRoi,
} from './hybrid-roi.mjs';

const clear = (box, sure = true, presence = 'PRESENT') => ({
  visibility: 'GOOD',
  objects: [{ label: 'Target', presence, box2d: box }],
  parts: [{ object: 'Target', part: 'Target', sure }],
});
const input = { width: 1080, height: 1920, target: 'Target' };
const small = [350, 400, 373, 438],
  large = [350, 400, 550, 610];
const crop = { left: 255, top: 400, width: 300, height: 280 };
const registered = { crop, projectedBox: small };

test('uses full frame for a large grounded target and a detection crop for a small one', () => {
  assert.equal(
    planHybridRoi({ ...input, current: clear(large) }).method,
    'keep-full',
  );
  assert.equal(
    planHybridRoi({ ...input, current: clear(small) }).method,
    'detection-crop',
  );
  assert.equal(
    planHybridRoi({ ...input, current: clear(small, false) }).method,
    'keep-full',
  );
  assert.equal(
    planHybridRoi({ ...input, current: clear(small), fallback: true }).method,
    'keep-full',
  );
  assert.equal(
    planHybridRoi({ ...input, current: clear(small), cropBudget: false })
      .method,
    'keep-full',
  );
});

test('uses a registered footprint for a small or unresolved target, but never a blocked camera', () => {
  assert.equal(
    planHybridRoi({ ...input, registration: registered }).method,
    'reference-crop',
  );
  assert.equal(
    planHybridRoi({
      ...input,
      current: clear(null, false, 'ABSENT'),
      registration: registered,
    }).method,
    'reference-crop',
  );
  assert.equal(
    planHybridRoi({ ...input, registration: registered, blocked: true }).method,
    'uncertain',
  );
  assert.equal(
    planHybridRoi({ ...input, registration: registered, cropBudget: false })
      .method,
    'full-frame',
  );
});

test('observes current evidence once per stage and does not judge an old observation', async () => {
  const calls = [];
  const deps = {
    readFull: async () => {
      calls.push('full');
      return { data: clear(large) };
    },
    readCrop: async () => {
      calls.push('crop');
      return { data: clear(null, false, 'ABSENT') };
    },
    judge: async (visual) => {
      calls.push('judge');
      return visual.data.objects[0].presence;
    },
  };
  assert.equal((await observeHybrid({ ...input, ...deps })).result, 'PRESENT');
  assert.deepEqual(calls.splice(0), ['full', 'judge']);
  assert.equal(
    (await observeHybrid({ ...input, registration: registered, ...deps }))
      .result,
    'ABSENT',
  );
  assert.deepEqual(calls.splice(0), ['crop', 'judge']);
  assert.equal(
    (await observeHybrid({ ...input, blocked: true, ...deps })).result,
    null,
  );
  assert.deepEqual(calls, []);
  await observeHybrid({
    ...input,
    ...deps,
    readFull: async () => {
      calls.push('full');
      return { data: clear(small) };
    },
  });
  assert.deepEqual(calls.splice(0), ['full', 'crop', 'judge']);
});

test('revalidates the new crop on adjacent frames and expires reuse on gaps and scene changes', () => {
  let rejects = false;
  const calls = [];
  const session = createReferenceSession({
    reference: {},
    annotation: { footprints: { Target: small } },
    target: 'Target',
    maxAgeMs: 300,
    register: () => {
      calls.push('fresh');
      return {};
    },
    track: () => {
      calls.push('flow');
      return rejects ? { reason: 'too few points' } : {};
    },
    select: ({ query }) => ({ crop: { ...crop, left: query.left } }),
  });
  const q = {
    width: 100,
    height: 100,
    nativeWidth: 1000,
    nativeHeight: 1000,
    left: 0,
  };
  const advance = (
    timestampMs,
    sourceId = 'clip-a',
    left = 0,
    blocked = false,
  ) => session.advance({ ...q, left }, { timestampMs, sourceId, blocked });
  assert.equal(advance(0).method, 'fresh');
  assert.deepEqual(
    [advance(150, 'clip-a', 2).method, calls.at(-1)],
    ['reuse', 'flow'],
  );
  assert.equal(advance(200, 'clip-a', 4).crop.left, 4);
  assert.equal(advance(200).method, 'unavailable');
  assert.equal(advance(300).method, 'fresh');
  assert.equal(advance(400, 'clip-b').method, 'fresh');
  assert.equal(advance(780, 'clip-b').method, 'fresh');
  assert.equal(advance(930, 'clip-b').method, 'reuse');
  assert.equal(advance(1090, 'clip-b').method, 'fresh');
  rejects = true;
  assert.equal(advance(1240, 'clip-b').reuseRejected, 'too few points');
  assert.equal(advance(1300, 'clip-b', 0, true).method, 'unavailable');
  assert.equal(advance(1350, 'clip-b').method, 'fresh');
});
