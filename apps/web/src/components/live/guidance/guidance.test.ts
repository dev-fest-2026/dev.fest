import { resolveRegisteredArrow } from '../../../../scripts/registered-arrow';
import { describe, expect, it } from 'vitest';
import { drawScene, TONE_COLOR, type Ctx } from './draw';
import type { AnchorTracker } from './anchors';
import { boxPx, follow, isDrawable, labelPos, resolveScene, toPx, turnsClockwise, trackedAlpha } from './layout';
import { highlightsScene, type Scene } from './scene';

const view = { width: 640, height: 480, mirrored: false };
const mirror = { ...view, mirrored: true };

/** Records every call and property write; measureText assumes 7 px per character. */
function fakeCtx() {
  const calls: { op: string; args: unknown[] }[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, op: string) =>
      op === 'measureText'
        ? (text: string) => ({ width: text.length * 7 })
        : (...args: unknown[]) => void calls.push({ op, args }),
    set: (_t, op: string, value) => (calls.push({ op: `${op}=`, args: [value] }), true),
  });
  return { ctx: ctx as unknown as Ctx, calls };
}

describe('layout', () => {
  it('maps grid points to pixels and flips x when mirrored', () => {
    expect(toPx([500, 250], view)).toEqual({ x: 160, y: 240 });
    expect(toPx([500, 250], mirror)).toEqual({ x: 480, y: 240 });
  });

  it('maps boxes, clamps them to the frame and drops empty ones', () => {
    expect(boxPx([100, 200, 500, 300], view)).toEqual({ x: 128, y: 48, w: 64, h: 192 });
    expect(boxPx([100, 200, 500, 300], mirror)).toMatchObject({ x: 448, w: 64 });
    expect(boxPx([-50, 900, 400, 1200], view)).toMatchObject({ x: 576, y: 0, w: 64 });
    expect(boxPx([300, 300, 300, 400], view)).toBeNull();
  });

  it('rejects malformed coordinates instead of drawing them somewhere wrong', () => {
    expect(isDrawable({ kind: 'marker', at: [NaN, 3], tone: 'guide' })).toBe(false);
    expect(isDrawable({ kind: 'region', box: [1, 2, 3] as never, tone: 'guide' })).toBe(false);
    expect(isDrawable({ kind: 'rotate', at: [5, 5], radius: 0, clockwise: true, tone: 'guide' })).toBe(false);
    expect(isDrawable({ kind: 'arrow', from: [1, 1], to: [2, 2], tone: 'wrong' })).toBe(true);
  });

  it('turns a rotation the other way in a mirrored preview', () => {
    expect(turnsClockwise(true, view)).toBe(true);
    expect(turnsClockwise(true, mirror)).toBe(false);
  });

  it('keeps labels inside the view: above the anchor, below it near the top edge', () => {
    expect(labelPos({ x: 320, y: 200 }, 100, 20, 4, view)).toEqual({ x: 270, y: 176 });
    expect(labelPos({ x: 5, y: 10 }, 100, 20, 4, view)).toEqual({ x: 0, y: 14 });
    expect(labelPos({ x: 635, y: 200 }, 100, 20, 4, view).x).toBe(540);
  });
});

describe('drawScene', () => {
  it('turns perception highlights into labelled guide regions', () => {
    expect(highlightsScene([{ label: 'panel', box2d: [1, 2, 3, 4] }, { label: 'bad', box2d: [1] }])).toEqual([
      { kind: 'region', box: [1, 2, 3, 4], tone: 'guide', label: 'panel' },
    ]);
  });

  it('draws every primitive kind in its tone, with labels, and skips invalid ones', () => {
    const scene: Scene = [
      { kind: 'region', box: [100, 100, 400, 400], tone: 'guide', label: 'bracket' },
      { kind: 'marker', at: [300, 300], tone: 'wrong', label: 'this one' },
      { kind: 'arrow', from: [600, 500], to: [300, 500], tone: 'guide' },
      { kind: 'rotate', at: [500, 800], radius: 60, clockwise: true, tone: 'guide' },
      { kind: 'badge', text: 'Step done', tone: 'success' },
      { kind: 'marker', at: [Infinity, 0], tone: 'caution', label: 'never' },
    ];
    const { ctx, calls } = fakeCtx();
    drawScene(ctx, scene, view);
    const texts = calls.filter((c) => c.op === 'fillText').map((c) => c.args[0]);
    expect(texts).toEqual(['bracket', 'this one', 'Step done']);
    const colors = new Set(calls.filter((c) => c.op === 'strokeStyle=' || c.op === 'fillStyle=').map((c) => c.args[0]));
    for (const tone of ['guide', 'wrong', 'success'] as const) expect(colors).toContain(TONE_COLOR[tone]);
    expect(colors).not.toContain(TONE_COLOR.caution);
    expect(calls[0]).toEqual({ op: 'clearRect', args: [0, 0, 640, 480] });
  });

  it('an empty scene only clears the canvas', () => {
    const { ctx, calls } = fakeCtx();
    drawScene(ctx, [], view);
    expect(calls).toEqual([{ op: 'clearRect', args: [0, 0, 640, 480] }]);
  });
});

describe('anchored primitives', () => {
  it('move and scale with their anchor box', () => {
    const origin = [100, 100, 300, 300] as [number, number, number, number];
    const now = [200, 300, 600, 700] as [number, number, number, number]; // moved and twice as big
    expect(follow({ kind: 'region', box: origin, tone: 'guide' }, origin, now).box).toEqual(now);
    expect(follow({ kind: 'marker', at: [200, 200], tone: 'guide' }, origin, now).at).toEqual([400, 500]);
    expect(follow({ kind: 'arrow', from: [100, 300], to: [100, 400], tone: 'guide' }, origin, now)).toMatchObject({ from: [200, 700], to: [200, 900] });
    expect(follow({ kind: 'rotate', at: [200, 200], radius: 50, clockwise: true, tone: 'guide' }, origin, now).radius).toBe(100);
  });

  it('are drawn where the tracker sees the part, and left out while it is lost', () => {
    const states: Record<string, unknown> = { panel: { box: [110, 120, 310, 320], origin: [100, 100, 300, 300], confidence: 0.8 } };
    const tracker = { canPlace: () => true, get: (id: string) => states[id] ?? null } as unknown as AnchorTracker;
    const scene: Scene = [
      { kind: 'region', box: [100, 100, 300, 300], tone: 'guide', anchor: 'panel' },
      { kind: 'marker', at: [50, 50], tone: 'wrong', anchor: 'lost' },
      { kind: 'marker', at: [50, 50], tone: 'guide' },
      { kind: 'badge', text: 'hi', tone: 'caution' },
    ];
    const out = resolveScene(scene, tracker, 100, 50);
    expect(out).toHaveLength(3);
    expect(out[0]).toMatchObject({ box: [110, 120, 310, 320] });
    expect(resolveScene(scene, null, 100, 50).map((p) => p.kind)).toEqual(['badge']);
  });

  it('moves installation arrow endpoints independently and hides the arrow on endpoint loss', () => {
    const states: Record<string, unknown> = {
      part: { origin: [100, 100, 200, 200], box: [100, 200, 200, 300], confidence: 0.8 },
      site: { origin: [400, 500, 500, 600], box: [420, 490, 520, 590], confidence: 0.6 },
    };
    const tracker = { canPlace: () => true, get: (id: string) => states[id] ?? null } as unknown as AnchorTracker;
    const arrow: Scene = [{ kind: 'arrow', from: [150, 150], to: [450, 550], tone: 'guide', anchor: 'part', destinationAnchor: 'site' }];
    expect(resolveScene(arrow, tracker, 100, 50)).toMatchObject([{ from: [150, 250], to: [470, 540] }]);
    delete states.site;
    expect(resolveScene(arrow, tracker, 100, 50)).toEqual([]);
  });

  it('highlights are tied to an anchor only when one is tracked', () => {
    const scene = highlightsScene([{ label: 'a', box2d: [1, 2, 3, 4] }, { label: 'b', box2d: [1, 2, 3, 4] }], 'guide', (l) => l === 'a');
    expect(scene.map((p) => ('anchor' in p ? p.anchor : undefined))).toEqual(['a', undefined]);
  });
});

describe('trackedAlpha', () => {
  it('full while well tracked, fading towards the loss threshold, never invisible while still drawn', () => {
    expect(trackedAlpha(0.9)).toBe(1);
    expect(trackedAlpha(0.6)).toBeCloseTo(1);
    expect(trackedAlpha(0.45)).toBeCloseTo(0.5);
    expect(trackedAlpha(0.3)).toBe(0.25);
  });
});

describe('offline registered destination', () => {
  it('keeps the current destination fixed while the source moves and hides on either loss', () => {
    const sourceBox = [100, 100, 200, 200] as [number, number, number, number];
    const movedBox = [100, 190, 200, 290] as [number, number, number, number];
    const box = [420, 490, 520, 590] as [number, number, number, number];
    const source = { get: () => ({ origin: sourceBox, box: movedBox, confidence: 0.7 }), canPlace: () => true, clearViewPrompt: null };
    const destination = { timestampMs: 100, projectedBox: box, projectedPoint: [455, 565] as [number, number] };
    expect(resolveRegisteredArrow(source, 'led', [150, 150], 90, 100, destination)).toMatchObject({
      from: [150, 240], to: [455, 565],
    });
    expect(resolveRegisteredArrow({ ...source, get: () => null }, 'led', [150, 150], 90, 100, destination)).toBeNull();
    expect(resolveRegisteredArrow(source, 'led', [150, 150], 90, 100, null)).toBeNull();
    expect(resolveRegisteredArrow(source, 'led', [150, 150], 90, 101, destination)).toBeNull();
    expect(resolveRegisteredArrow({ ...source, canPlace: () => false }, 'led', [150, 150], 90, 100, destination)).toBeNull();
  });
});
