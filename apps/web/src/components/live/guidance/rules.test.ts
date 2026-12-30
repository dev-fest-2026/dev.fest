import type { ObservationResult } from '@guidelens/shared';
import { describe, expect, it } from 'vitest';
import { agrees, guidanceScene, guideShown, MISTAKE_ANCHOR, parentFor, placeScene, TARGET_ANCHOR, type Guide } from './rules';

const guide: NonNullable<ObservationResult['guide']> = { target: 'Left panel', box2d: [200, 100, 600, 300], point: [400, 200], motion: 'MOVE', goal: [400, 600], certainty: 'POSSIBLE' };
const obs = (over: Partial<ObservationResult> = {}): ObservationResult => ({
  stepId: 's1',
  phase: 'IN_PROGRESS',
  message: null,
  highlights: [{ label: 'panel', box2d: [100, 100, 700, 400] }],
  mistake: null,
  observedState: '',
  change: null,
  guide,
  memory: { stepId: 's1', observations: 1, lastState: '', lastCriteria: {}, streak: null },
  ...over,
});
const kinds = (s: { kind: string }[]) => s.map((p) => p.kind);

describe('guidance rules', () => {
  it('two looks agree on a part when they name it alike and point close together', () => {
    expect(agrees(guide, { ...guide, target: 'left panel ', point: [450, 250] })).toBe(true);
    expect(agrees(guide, { ...guide, point: [400, 500] })).toBe(false);
    expect(agrees(guide, { ...guide, target: 'right panel' })).toBe(false);
    expect(agrees(null, guide)).toBe(false);
  });

  it('shows the target and its movement only once confirmed, tied to the target anchor', () => {
    expect(kinds(guidanceScene(obs(), true))).toEqual(['region']);
    const destination: ObservationResult['highlights'][number] = { label: 'mount', box2d: [300, 500, 500, 700] };
    const shown = guidanceScene(obs({ highlights: [destination] }), true);
    expect(kinds(shown)).toEqual(['region', 'arrow']);
    expect(shown[0]).toMatchObject({ label: 'Left panel: move', anchor: TARGET_ANCHOR });
    expect(shown[1]).toMatchObject({ from: [400, 200], to: [400, 600], destinationAnchor: 'object:0' });
    expect(placeScene(shown, (id) => id === TARGET_ANCHOR, true).map((p) => p.kind)).toEqual(['region']);
    expect(kinds(guidanceScene(obs({ highlights: [destination, destination] }), true))).toEqual(['region']);
    expect(guidanceScene(obs(), false)).toEqual([{ kind: 'region', box: [100, 100, 700, 400], tone: 'guide', label: 'panel', anchor: 'object:0' }]);
  });

  it('keeps identical display labels tied to different boxes', () => {
    const highlights: ObservationResult['highlights'] = [
      { label: 'washer', box2d: [100, 100, 200, 200] },
      { label: 'washer', box2d: [100, 500, 200, 600] },
    ];
    expect(guidanceScene(obs({ highlights }), false)).toMatchObject([
      { label: 'washer', anchor: 'object:0', box: highlights[0]!.box2d },
      { label: 'washer', anchor: 'object:1', box: highlights[1]!.box2d },
    ]);
  });

  it('draws each motion generically: raise without a goal, rotation, press', () => {
    const up = guidanceScene(obs({ guide: { ...guide, motion: 'RAISE', goal: null } }), true);
    expect(up[1]).toMatchObject({ kind: 'arrow', from: [400, 200], to: [0, 200] });
    expect(guidanceScene(obs({ guide: { ...guide, motion: 'ROTATE_CCW', goal: null } }), true)[1]).toMatchObject({ kind: 'rotate', clockwise: false, radius: 100 });
    expect(kinds(guidanceScene(obs({ guide: { ...guide, motion: 'PRESS' } }), true))).toEqual(['region', 'marker']);
    expect(kinds(guidanceScene(obs({ guide: { ...guide, motion: 'NONE' } }), true))).toEqual(['region']);
  });

  it('ready: green objects and a prompt to check; unsure: only what to show, nothing placed', () => {
    const ready = guidanceScene(obs({ phase: 'READY_TO_VERIFY', guide: null }), true);
    expect(ready.map((p) => p.tone)).toEqual(['success', 'success']);
    expect(ready[1]).toMatchObject({ kind: 'badge' });
    expect(guidanceScene(obs({ phase: 'UNCERTAIN', message: 'Move back' }), true)).toEqual([{ kind: 'badge', text: 'Move back', tone: 'caution' }]);
  });

  it('untracked graphics show only while the picture matches; tracked ones and badges always', () => {
    const scene = [...guidanceScene(obs({ guide: { ...guide, goal: null, motion: 'RAISE' } }), true), { kind: 'badge' as const, text: 'x', tone: 'caution' as const }];
    expect(kinds(placeScene(scene, (a) => a === TARGET_ANCHOR, false))).toEqual(['region', 'arrow', 'badge']);
    expect(kinds(placeScene(scene, () => false, false))).toEqual(['badge']);
    const still = placeScene(scene, () => false, true);
    expect(still.every((p) => p.kind === 'badge' || !p.anchor)).toBe(true);
  });
});

describe('visual correction', () => {
  const where: Guide = { target: 'Middle screw', box2d: [300, 500, 400, 600], point: [350, 550], motion: 'ROTATE_CCW', goal: null };
  const mistake = { kind: 'UNEXPECTED' as const, mistakeId: null, evidence: 'over-tightened', where };

  it('a confirmed mistake shows the wrong part in red with its fix, tied to its own anchor', () => {
    const scene = guidanceScene(obs({ phase: 'MISTAKE', mistake, guide: null }), false);
    expect(kinds(scene)).toEqual(['region', 'rotate']);
    expect(scene.every((p) => p.tone === 'wrong' && p.kind !== 'badge' && p.anchor === MISTAKE_ANCHOR)).toBe(true);
    expect(scene[0]).toMatchObject({ label: 'Middle screw: turn anticlockwise' });
  });

  it('without a location, the objects as before; once corrected, the red graphics are gone', () => {
    expect(guidanceScene(obs({ phase: 'MISTAKE', mistake: { ...mistake, where: null }, guide: null }), false)).toEqual([
      { kind: 'region', box: [100, 100, 700, 400], tone: 'guide', label: 'panel', anchor: 'object:0' },
    ]);
    const after = guidanceScene(obs({ phase: 'IN_PROGRESS', mistake: null }), true);
    expect(after.some((p) => p.tone === 'wrong')).toBe(false);
    expect(after[0]).toMatchObject({ anchor: TARGET_ANCHOR });
  });
});

describe('which object a part is followed through', () => {
  const objects = [
    { label: 'Table', box2d: [0, 0, 1000, 1000] as [number, number, number, number] },
    { label: 'Hand', box2d: [200, 200, 800, 600] as [number, number, number, number] },
  ];
  it('the smallest object holding the part centre', () => {
    expect(parentFor([300, 300, 400, 350], objects)).toBe('Hand');
    expect(parentFor([300, 700, 400, 750], objects)).toBe('Table');
  });
  it('none when the part is (nearly) the object itself or outside every object', () => {
    expect(parentFor([210, 210, 790, 590], [objects[1]!])).toBeNull();
    expect(parentFor([900, 900, 950, 950], [objects[1]!])).toBeNull();
  });
});

describe('when a guide may be drawn', () => {
  it('confirmed guides always; a single look only for a clearly identifiable part that is tracked', () => {
    expect(guideShown(guide, true, false)).toBe(true);
    expect(guideShown({ ...guide, certainty: 'CLEAR' }, false, true)).toBe(true);
    expect(guideShown({ ...guide, certainty: 'CLEAR' }, false, false)).toBe(false); // not tracked: not reliable enough
    expect(guideShown(guide, false, true)).toBe(false); // similar neighbours (fingers): keep the two-look rule
    expect(guideShown(null, true, true)).toBe(false);
  });
});
