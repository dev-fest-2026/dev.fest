import assert from 'node:assert/strict';
import { test } from 'node:test';
import { proposeNativeCrop, toFullFrame } from './vision-roi.mjs';

const grounded = { label: 'D7 LED', presence: 'PRESENT', box2d: [302, 321, 395, 403] };
const input = { width: 1080, height: 1920, target: 'D7 LED', objects: [grounded] };

test('selects a padded native crop and round-trips to full-frame coordinates', () => {
  const roi = proposeNativeCrop(input);
  assert.deepEqual(roi, { left: 263, top: 437, width: 256, height: 465 });
  assert.deepEqual(toFullFrame([0, 0, 1000, 1000], roi, 1080, 1920), [228, 244, 470, 481]);
});

test('abstains when the required identity or location is missing, ambiguous, or fallback', () => {
  assert.equal(proposeNativeCrop({ ...input, fallback: true }), null);
  assert.equal(proposeNativeCrop({ ...input, objects: [grounded, { ...grounded }] }), null);
  assert.equal(proposeNativeCrop({ ...input, target: 'R7 resistor', objects: [
    { label: 'R7 resistor', presence: 'ABSENT', box2d: null },
  ] }), null);
  assert.equal(proposeNativeCrop({ ...input, objects: [{ ...grounded, box2d: [20, 100, 900, 910] }] }), null);
  assert.equal(toFullFrame([-1, 12], { left: 0, top: 0, width: 256, height: 256 }, 1080, 1920), null);
});

test('clamps the native crop to the edge without resizing it', () => {
  const roi = proposeNativeCrop({ ...input, objects: [{ ...grounded, box2d: [940, 960, 995, 997] }] });
  assert.deepEqual(roi, { left: 824, top: 1645, width: 256, height: 275 });
  assert.deepEqual(toFullFrame([1000, 1000], roi, 1080, 1920), [1000, 1000]);
});
