import { OBSERVE_HISTORY_MAX, observeStepSchema } from '@guidelens/shared';
import type { Part } from '@google/genai';
import { describe, expect, it, vi } from 'vitest';
import type { VisionStep } from '../vision/vision-input.js';
import { analyseFrame, describeParts, locate, mergeLook } from './analyse.js';

const step: VisionStep = {
  id: 'step-2',
  title: 'Raise the index finger',
  instruction: 'Extend only the index finger.',
  expectedResult: 'Thumb and index finger extended',
  requiredObjects: ['Hand'],
  criteria: [{ id: 'c1', type: 'object', condition: 'Index finger extended', mandatory: true }],
  commonMistakes: [],
  previousStep: null,
  nextStep: null,
};
const img = (n: number) => ({ bytes: new Uint8Array([0xff, 0xd8, 0xff, n]), mimeType: 'image/jpeg' });
const dataOf = (p: Part) => p.inlineData?.data;

const finger = (part: string, state: string, x: number, sure = true) => ({
  object: 'Hand', part, evidence: '...', state, sure, point: [300, x], box2d: [200, x - 20, 400, x + 20],
});
const report = {
  visibility: 'GOOD' as const,
  activity: 'IDLE' as const,
  objects: [{ label: 'Hand', presence: 'PRESENT' as const, box2d: [100, 100, 900, 700] }],
  parts: [finger('thumb', 'extended', 600), finger('index finger', 'folded', 500), finger('middle finger', 'folded', 400, false)],
  change: null,
};
const judgement = {
  partChecks: [] as { part: string; status: 'OK' | 'TODO' | 'WRONG'; motion: 'LOWER' | 'RAISE' | 'NONE' }[],
  criteria: [{ criterionId: 'c1', status: 'NOT_YET' as const, evidence: 'index finger folded' }],
  stepStarted: false,
  mistake: null,
  viewRequest: null,
  guide: { target: 'Index finger', motion: 'RAISE' as const },
};
const answers = () =>
  vi.fn().mockResolvedValueOnce({ data: report, model: 'm', latencyMs: 2, fallback: false }).mockResolvedValueOnce({ data: judgement, model: 'm', latencyMs: 1, fallback: false });

async function partsFor(earlier: Parameters<typeof analyseFrame>[5]) {
  const generateStructured = answers();
  await analyseFrame({ generateStructured }, step, img(9), [img(1)], null, earlier);
  return (generateStructured.mock.calls[0]![0] as { parts: Part[] }).parts;
}

describe('analyseFrame: two stages', () => {
  it('stage 1 sees the frame but not the step, its expected result or reference images', async () => {
    const parts = await partsFor(undefined);
    const text = parts.map((p) => p.text ?? '').join(' ');
    expect(text).toContain('Hand');
    expect(text).not.toMatch(/index finger|Thumb and index|Raise/);
    expect(parts.filter((p) => p.inlineData)).toHaveLength(1);
  });

  it('stage 2 judges the step from the part report as text only; locations come from stage 1', async () => {
    const generateStructured = answers();
    const out = await analyseFrame({ generateStructured }, step, img(9), [], null);
    const judge = generateStructured.mock.calls[1]![0] as { parts: Part[] };
    expect(judge.parts.every((p) => !p.inlineData)).toBe(true);
    expect(judge.parts[0]!.text).toContain('"part": "index finger"');
    expect(out.latencyMs).toBe(3);
    expect(out.data.guide).toEqual({ target: 'index finger', point: [300, 500], box2d: [200, 480, 400, 520], motion: 'RAISE', goal: null, certainty: 'POSSIBLE' });
    expect(out.data.observedState).toBe('Hand: thumb extended, index finger folded, middle finger folded (unsure)');
  });
});

describe('stage 2 cache', () => {
  it('an unchanged report on the same step is judged once', async () => {
    const cache = new Map();
    const generateStructured = vi.fn()
      .mockResolvedValueOnce({ data: report, model: 'm', latencyMs: 1, fallback: false })
      .mockResolvedValueOnce({ data: judgement, model: 'm', latencyMs: 1, fallback: false })
      .mockResolvedValueOnce({ data: report, model: 'm', latencyMs: 1, fallback: false })
      .mockResolvedValueOnce({ data: { ...report, parts: report.parts.map((p, i) => ({ ...p, part: report.parts[(i + 1) % report.parts.length]!.part })) }, model: 'm', latencyMs: 1, fallback: false })
      .mockResolvedValueOnce({ data: judgement, model: 'm', latencyMs: 1, fallback: false });
    await analyseFrame({ generateStructured }, step, img(9), [], null, [], cache);
    const again = await analyseFrame({ generateStructured }, step, img(9), [], null, [], cache);
    expect(generateStructured).toHaveBeenCalledTimes(3);
    expect(again.data.guide?.target).toBe('index finger');
    await analyseFrame({ generateStructured }, step, img(9), [], null, [], cache); // swapped identities: judged again
    expect(generateStructured).toHaveBeenCalledTimes(5);
  });
});

describe('merging the two stages', () => {
  it('a criterion about a required object the look does not show is NOT_VISIBLE, whatever the judge said', () => {
    const board = { ...step, requiredObjects: ['Board', 'Resonator'], criteria: [
      { id: 'c1', type: 'position' as const, condition: 'The resonator is on the board', mandatory: true },
      { id: 'c2', type: 'object' as const, condition: 'The board is flat', mandatory: false },
    ] };
    const seen = { ...report, objects: [{ label: 'Board', presence: 'PRESENT' as const, box2d: null }], parts: [] };
    const judged = { ...judgement, criteria: [
      { criterionId: 'c1', status: 'NOT_YET' as const, evidence: '' },
      { criterionId: 'c2', status: 'SATISFIED' as const, evidence: '' },
    ] };
    expect(mergeLook(seen, judged, board).criteria.map((c) => c.status)).toEqual(['NOT_VISIBLE', 'SATISFIED']);
    const shown = { ...seen, parts: [{ ...finger('resonator', 'on the board', 500), object: 'Resonator' }] };
    expect(mergeLook(shown, judged, board).criteria.map((c) => c.status)).toEqual(['NOT_YET', 'SATISFIED']);
  });

  it('places a target by its report name (exact, then one containing the other)', () => {
    expect(locate(report, 'the index finger')?.target).toBe('index finger');
    expect(locate(report, 'index')?.target).toBe('index finger');
  });

  it('places nothing for an unknown, ambiguous or unsure part', () => {
    expect(locate(report, 'ring finger')).toBeNull();
    expect(locate(report, 'finger')).toBeNull();
    expect(mergeLook(report, { ...judgement, guide: { target: 'middle finger', motion: 'RAISE' } }).guide).toBeNull();
  });

  it('does not place a whole-object target with ambiguous identity or unconfirmed presence', () => {
    const hand = report.objects[0]!;
    expect(locate({ ...report, objects: [hand, { ...hand, box2d: [5, 10, 20, 25] }] }, 'Hand')).toBeNull();
    expect(locate({ ...report, objects: [{ ...hand, presence: 'NOT_VISIBLE' }] }, 'Hand')).toBeNull();
  });

  it('a whole object or an only part is CLEAR; one of several similar parts is POSSIBLE', () => {
    expect(locate(report, 'Hand')).toMatchObject({ target: 'Hand', point: [500, 400], certainty: 'CLEAR' });
    expect(locate({ ...report, parts: [finger('thumb', 'extended', 600)] }, 'thumb')?.certainty).toBe('CLEAR');
  });

  it('puts the red marker on the reported wrong part', () => {
    const merged = mergeLook(report, {
      ...judgement,
      partChecks: [{ part: 'thumb', status: 'WRONG', motion: 'LOWER' }],
      mistake: { kind: 'PREMATURE', mistakeId: null, evidence: 'thumb up', certainty: 'CLEAR', correction: 'Lower the thumb' },
    });
    expect(merged.mistake?.where).toEqual({ target: 'thumb', point: [300, 600], box2d: [200, 580, 400, 620], motion: 'LOWER', goal: null });
  });

  it('marks the same wrong part whatever order several are named in, skipping ones it cannot place', () => {
    const mistake = { kind: 'UNEXPECTED' as const, mistakeId: null, evidence: '', certainty: 'CLEAR' as const, correction: '' };
    const wrongAt = (...parts: string[]) =>
      mergeLook(report, { ...judgement, mistake, partChecks: parts.map((part) => ({ part, status: 'WRONG' as const, motion: 'LOWER' as const })) }).mistake?.where?.target;
    expect(wrongAt('thumb', 'index finger')).toBe('index finger');
    expect(wrongAt('index finger', 'thumb')).toBe('index finger');
    expect(wrongAt('middle finger', 'thumb')).toBe('thumb'); // middle is unsure
    expect(wrongAt()).toBeUndefined();
    // TODO parts are unfinished work, never marked red.
    expect(mergeLook(report, { ...judgement, mistake, partChecks: [{ part: 'thumb', status: 'TODO', motion: 'RAISE' }] }).mistake?.where).toBeNull();
  });

  it('drops a guide with no movement', () => {
    expect(mergeLook(report, { ...judgement, guide: { target: 'thumb', motion: 'NONE' } }).guide).toBeNull();
  });

  it('describes objects when no parts are reported', () => {
    expect(describeParts({ ...report, parts: [] })).toBe('Hand present');
  });
});

describe('analyseFrame with earlier frames', () => {
  it('without earlier frames sends the context and the current frame last', async () => {
    const parts = await partsFor(undefined);
    expect(parts).toHaveLength(3);
    expect(parts.at(-2)!.text).toMatch(/^Current camera frame/);
    expect(dataOf(parts.at(-1)!)).toBe(Buffer.from(img(9).bytes).toString('base64'));
  });

  it('puts earlier frames oldest first, labelled, right before the current frame', async () => {
    const parts = await partsFor([
      { image: img(3), secondsAgo: 1.2 },
      { image: img(2), secondsAgo: 4 },
    ]);
    expect(parts).toHaveLength(7);
    expect(parts[1]!.text).toBe('Earlier frame 1 of 2, 4.0 s before the current frame (evidence of the action only):');
    expect(dataOf(parts[2]!)).toBe(Buffer.from(img(2).bytes).toString('base64'));
    expect(parts[3]!.text).toMatch(/^Earlier frame 2 of 2, 1\.2 s/);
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
