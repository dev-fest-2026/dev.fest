import { OBSERVE_HISTORY_MAX, observeStepSchema } from '@guidelens/shared';
import type { Part } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import type { VisionStep } from '../vision/vision-input.js';
import { analyseFrame } from './analyse.js';

const step: VisionStep = {
  id: 'step-2',
  title: 'Raise the index finger',
  instruction: 'Extend only the index finger.',
  expectedResult: null,
  requiredObjects: ['Hand'],
  criteria: [{ id: 'c1', type: 'object', condition: 'Index finger extended', mandatory: true }],
  commonMistakes: [],
  previousStep: null,
  nextStep: null,
};
const img = (n: number) => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, n]), mimeType: 'image/jpeg' });
const dataOf = (p: Part) => p.inlineData?.data;

async function partsFor(earlier: Parameters<typeof analyseFrame>[5]) {
  const generateStructured = vi.fn().mockResolvedValue({ data: {} });
  await analyseFrame({ generateStructured }, step, img(9), [img(1)], null, earlier);
  return (generateStructured.mock.calls[0]![0] as { parts: Part[] }).parts;
}

describe('analyseFrame with earlier frames', () => {
  it('without earlier frames sends the context, references and the current frame last', async () => {
    const parts = await partsFor(undefined);
    expect(parts).toHaveLength(5);
    expect(parts.at(-2)!.text).toMatch(/^Current camera frame/);
    expect(dataOf(parts.at(-1)!)).toBe(Buffer.from(img(9).bytes).toString('base64'));
  });

  it('puts earlier frames oldest first, labelled, right before the current frame', async () => {
    const parts = await partsFor([
      { image: img(3), secondsAgo: 1.2 },
      { image: img(2), secondsAgo: 4 },
    ]);
    expect(parts).toHaveLength(9);
    expect(parts[3]!.text).toBe('Earlier frame 1 of 2, 4.0 s before the current frame (evidence of the action only):');
    expect(dataOf(parts[4]!)).toBe(Buffer.from(img(2).bytes).toString('base64'));
    expect(parts[5]!.text).toMatch(/^Earlier frame 2 of 2, 1\.2 s/);
    expect(parts.at(-2)!.text).toMatch(/^Current camera frame/);
    expect(dataOf(parts.at(-1)!)).toBe(Buffer.from(img(9).bytes).toString('base64'));
  });
});

describe('observeStepSchema previousFrames', () => {
  const base = { stepId: '00000000-0000-4000-8000-000000000000', frame: 'A'.repeat(200) };
  const prev = { frame: 'B'.repeat(200), secondsAgo: 2 };

  it('is optional (older clients) and defaults to none', () => {
    expect(observeStepSchema.parse(base).previousFrames).toEqual([]);
  });

  it(`accepts up to ${OBSERVE_HISTORY_MAX} frames and refuses more or bad ages`, () => {
    expect(observeStepSchema.safeParse({ ...base, previousFrames: Array(OBSERVE_HISTORY_MAX).fill(prev) }).success).toBe(true);
    expect(observeStepSchema.safeParse({ ...base, previousFrames: Array(OBSERVE_HISTORY_MAX + 1).fill(prev) }).success).toBe(false);
    expect(observeStepSchema.safeParse({ ...base, previousFrames: [{ ...prev, secondsAgo: -1 }] }).success).toBe(false);
    expect(observeStepSchema.safeParse({ ...base, previousFrames: [{ ...prev, frame: 'B'.repeat(300_000) }] }).success).toBe(false);
  });
});
