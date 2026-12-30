import { describe, expect, it } from 'vitest';
import { AnchorTracker, TRACK_H, TRACK_W } from './anchors';

import { resolveScene } from './layout';
import { placeScene } from './rules';
import type { Scene } from './scene';

const W = TRACK_W;
const H = TRACK_H;
const SIZE = 40;

// A smooth random texture on a SIZE×SIZE patch whose top-left is at (px, py); flat grey elsewhere.
let s = 7;
const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
const BLOBS = Array.from({ length: 40 }, () => ({ x: rnd() * SIZE, y: rnd() * SIZE, r: 2 + rnd() * 3, a: (rnd() - 0.5) * 200 }));

function frame(px: number, py: number, textured = true): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H).fill(128);
  if (!textured) return out;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = x - px;
      const v = y - py;
      if (u < 0 || v < 0 || u >= SIZE || v >= SIZE) continue;
      let val = 128;
      for (const b of BLOBS) val += b.a * Math.exp(-((u - b.x) ** 2 + (v - b.y) ** 2) / (2 * b.r * b.r));
      out[y * W + x] = val;
    }
  return out;
}

// Both patches stay fixed in world coordinates. A pan changes only the camera's crop.
const world = frame(75, 60);
const referencePatch = frame(14, 14);
for (let y = 14; y < 14 + SIZE; y++) {
  for (let x = 14; x < 14 + SIZE; x++) world[y * W + x] = referencePatch[y * W + x]!;
}

function cameraFrame(dx: number, dy: number, occluded = false): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(W * H).fill(128);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const sx = x + dx;
      const sy = y + dy;
      if (sx < 0 || sx >= W || sy < 0 || sy >= H) continue;
      if (occluded && sx >= 71 && sx < 119 && sy >= 56 && sy < 104) continue;
      pixels[y * W + x] = world[sy * W + sx]!;
    }
  }
  return pixels;
}

// Grid box [ymin, xmin, ymax, xmax] of the patch at (px, py).
const boxAt = (px: number, py: number) => [(py / H) * 1000, (px / W) * 1000, ((py + SIZE) / H) * 1000, ((px + SIZE) / W) * 1000] as [number, number, number, number];
const centre = (b: number[]) => ({ x: ((b[1]! + b[3]!) / 2 / 1000) * W, y: ((b[0]! + b[2]!) / 2 / 1000) * H });

const pair = (targetX: number | null, otherX: number, y = 40) => {
  const pixels = targetX === null ? new Uint8ClampedArray(W * H).fill(128) : frame(targetX, y);
  const front = frame(otherX, y);
  for (let row = y; row < y + SIZE; row++) {
    const start = row * W + otherX;
    pixels.set(front.subarray(start, start + SIZE), start);
  }
  return pixels;
};

describe('AnchorTracker', () => {
  it('seeds from local texture and requires a fresh seed after source occlusion', () => {
    const tracker = new AnchorTracker(W, H, { localSeedFeatures: true });
    tracker.push(cameraFrame(0, 0), 100);
    expect(tracker.seed('target', boxAt(75, 60), 100)).toBe(true);
    tracker.push(cameraFrame(3, -2), 200);
    const position = centre(tracker.get('target')!.box);
    expect(Math.abs(position.x - 92)).toBeLessThan(2);
    expect(Math.abs(position.y - 82)).toBeLessThan(2);
    tracker.push(cameraFrame(4, -2, true), 300);
    expect(tracker.get('target')).toBeNull();
    tracker.push(cameraFrame(4, -2), 400);
    expect(tracker.get('target')).toBeNull();
    expect(tracker.seed('target', boxAt(71, 62), 400)).toBe(true);
  });

  it('keeps guidance hidden across either pixel-identical outcome of a known overlap', () => {
    const carry = new AnchorTracker();
    const swap = new AnchorTracker();
    const before = boxAt(24, 40);
    const overlay: Scene = [{ kind: 'region', box: before, tone: 'guide', anchor: 'target' }];
    for (const tracker of [carry, swap]) {
      tracker.push(pair(24, 76), 100);
      expect(tracker.seed('target', before, 100)).toBe(true);
      expect(tracker.seed('other', boxAt(76, 40), 100)).toBe(true);
      expect(resolveScene(overlay, tracker, 100, 100)).toHaveLength(1);
      for (let i = 1; i <= 13; i++) {
        tracker.push(pair(24 + i * 2, 76 - i * 2), 100 + i * 100);
      }
      expect(resolveScene(overlay, tracker, 1400, 100)).toEqual([]);
    }

    // After overlap, hidden identity labels differ while the rendered pixels are identical.
    for (let i = 1; i <= 13; i++) {
      const left = 50 - i * 2;
      const right = 50 + i * 2;
      const stayed = pair(left, right);
      const exchanged = pair(right, left);
      // These histories first become pixel-identical once the textured rectangles separate.
      if (right - left < SIZE) continue;
      const at = 1400 + (i - 9) * 100;
      expect(exchanged).toEqual(stayed);
      carry.push(stayed, at);
      swap.push(exchanged, at);
      for (const tracker of [carry, swap]) {
        expect(tracker.get('target')).toBeNull();
        expect(resolveScene(overlay, tracker, at, 100)).toEqual([]);
      }
    }
    for (const tracker of [carry, swap]) expect(tracker.seed('target', before, 100)).toBe(false);
  });

  it('cannot distinguish a swap between samples from an unchanged scene without a prior cue', () => {
    const visible = pair(24, 76);
    const swapped = pair(76, 24);
    expect(swapped).toEqual(visible);

    const overlay: Scene = [{ kind: 'region', box: boxAt(24, 40), tone: 'guide', anchor: 'target' }];
    const display = (next: Uint8ClampedArray) => {
      const tracker = new AnchorTracker();
      tracker.push(visible, 100);
      expect(tracker.seed('target', boxAt(24, 40), 100)).toBe(true);
      tracker.push(next, 200);
      return resolveScene(overlay, tracker, 200, 100);
    };
    const unchanged = display(visible);
    expect(unchanged).toHaveLength(1);
    expect(display(swapped)).toEqual(unchanged);
  });

  it('drops a single seeded track before it can switch to the foreground lookalike', () => {
    const tr = new AnchorTracker();
    const box = boxAt(30, 40);
    const overlay: Scene = [{ kind: 'region', box, tone: 'guide', anchor: 'target' }];
    tr.push(pair(30, 86), 100);
    expect(tr.seed('target', box, 100)).toBe(true);
    for (let i = 1; i <= 56; i++) {
      tr.push(pair(30 + i, 86), 100 + i * 100);
      if (i === 10) expect(resolveScene(overlay, tr, 1100, 100)).toHaveLength(1);
    }
    // The stationary front object is now the only visible patch.
    tr.push(pair(null, 86), 5800);
    expect(tr.get('target')).toBeNull();
    expect(resolveScene(overlay, tr, 5800, 100)).toEqual([]);
    expect(tr.seed('target', box, 100)).toBe(false);
    expect(resolveScene([{ kind: 'marker', at: [500, 500], tone: 'guide' }], tr, 5800, 100)).toEqual([]);

    tr.push(pair(100, 46), 5900);
    expect(resolveScene(overlay, tr, 5900, 100)).toEqual([]);
    const identified = boxAt(100, 40);
    expect(tr.seed('target', identified, 5900)).toBe(true);
    const fresh: Scene = [{ kind: 'region', box: identified, tone: 'guide', anchor: 'target' }];
    expect(resolveScene(fresh, tr, 5900, 5900)).toMatchObject([{ box: identified }]);
  });

  it('rejects a lone anchor whose delayed answer predates a visible crossing', () => {
    const tr = new AnchorTracker();
    tr.push(pair(30, 86), 100);
    for (let i = 1; i <= 56; i++) tr.push(pair(30 + i, 86), 100 + i * 100);
    tr.push(pair(null, 86), 5800);
    expect(tr.seed('target', boxAt(30, 40), 100)).toBe(false);
    expect(tr.canPlace(5800, 100)).toBe(false);
  });

  it('prevents a delayed result that lost all points from drawing static geometry', () => {
    const tr = new AnchorTracker();
    const box = boxAt(40, 40);
    const staticScene: Scene = [{ kind: 'region', box, tone: 'guide' }];
    tr.push(frame(40, 40), 100);
    tr.push(frame(40, 40, false), 200);
    tr.push(frame(40, 40), 300);
    expect(tr.seed('target', box, 100)).toBe(false);
    expect(resolveScene(staticScene, tr, 300, 100)).toEqual([]);
    expect(tr.seed('target', box, 300)).toBe(true);
  });

  it('does not follow an unseeded lookalike after a visible single-track occlusion', () => {
    const tr = new AnchorTracker();
    const box = boxAt(48, 40);
    const overlay: Scene = [{ kind: 'region', box, tone: 'guide', anchor: 'target' }];
    tr.push(pair(48, 96), 100);
    expect(tr.seed('target', box, 100)).toBe(true);
    for (let i = 1; i <= 11; i++) tr.push(pair(48, 96 - i * 4), 100 + i * 100);
    // At complete overlap only the unseeded front object is visible.
    tr.push(pair(null, 48), 1300);
    for (let i = 1; i <= 5; i++) tr.push(pair(null, 48 - i * 4), 1300 + i * 100);
    expect(resolveScene(overlay, tr, 1800, 100)).toEqual([]);
    tr.push(pair(78, 26), 1900);
    expect(resolveScene(overlay, tr, 1900, 100)).toEqual([]);
    expect(tr.seed('target', box, 100)).toBe(false);
    expect(tr.seed('target', boxAt(78, 40), 1900)).toBe(true);
  });

  it('hides both identities when lookalikes meet and waits for fresh separated evidence', () => {
    const tr = new AnchorTracker();
    const y = 40;
    const overlay = (x: number): Scene => [
      { kind: 'region', box: boxAt(x, y), tone: 'guide', anchor: 'target' },
    ];
    tr.push(pair(24, 76), 100);
    expect(tr.seed('target', boxAt(24, y), 100)).toBe(true);
    expect(tr.seed('lookalike', boxAt(76, y), 100)).toBe(true);
    expect(resolveScene(overlay(24), tr, 100, 100)).toHaveLength(1);
    for (let i = 1; i <= 12; i++) {
      const at = 100 + i * 100;
      tr.push(pair(24 + i * 2, 76 - i * 2), at);
      if (i === 2) expect(resolveScene(overlay(24), tr, at, 100)).toHaveLength(1);
      if (i >= 8) expect(resolveScene(overlay(24), tr, at, 100)).toEqual([]);
    }
    // The front object continues left while the target is fully occluded.
    tr.push(pair(null, 50), 1400);
    expect(resolveScene(overlay(24), tr, 1400, 100)).toEqual([]);
    expect(tr.get('lookalike')).toBeNull();
    for (let i = 1; i <= 11; i++) {
      tr.push(pair(null, 50 - i * 2), 1400 + i * 100);
    }
    tr.push(pair(79, 28), 2600);
    expect(resolveScene(overlay(24), tr, 2600, 100)).toEqual([]);
    expect(tr.seed('target', boxAt(24, y), 100)).toBe(false);
    expect(tr.clearViewPrompt).toContain('Show a clearer view');
    const unclear: Scene = [{ kind: 'badge', text: 'Show both objects', tone: 'caution' }];
    expect(resolveScene(unclear, tr, 2600, 2600)).toEqual(unclear);
    expect(tr.clearViewPrompt).not.toBeNull();
    expect(tr.seed('unrelated', boxAt(28, y), 2600)).toBe(true);
    tr.confirmClearView('target', 2600, 2600);
    expect(tr.clearViewPrompt).not.toBeNull();
    expect(resolveScene(overlay(28), tr, 2600, 2600)).toEqual([]);
    expect(tr.seed('target', boxAt(79, y), 2600)).toBe(true);
    expect(resolveScene(overlay(79), tr, 2600, 2600)).toEqual([]);
    tr.confirmClearView('target', 100, 2600);
    expect(tr.clearViewPrompt).not.toBeNull();
    tr.confirmClearView('target', 2600, 2600);
    expect(tr.clearViewPrompt).toBeNull();
    const [shown] = resolveScene(overlay(79), tr, 2600, 2600);
    expect(shown).toMatchObject({ kind: 'region', box: boxAt(79, y) });
  });

  it('rejects a delayed observation when the objects cross during replay', () => {
    const tr = new AnchorTracker();
    tr.push(pair(24, 76), 100);
    for (let i = 1; i <= 12; i++) tr.push(pair(24 + i * 2, 76 - i * 2), 100 + i * 100);
    tr.push(pair(null, 50), 1400);
    tr.seedAll([{ id: 'target', box: boxAt(24, 40) }, { id: 'lookalike', box: boxAt(76, 40) }], 100);
    expect(tr.get('target')).toBeNull();
    expect(tr.get('lookalike')).toBeNull();
    expect(tr.canPlace(1400, 100)).toBe(false);
  });

  it('distinguishes an explicit guide alias from two overlapping object identities', () => {
    const tr = new AnchorTracker();
    tr.push(frame(40, 40), 100);
    const box = boxAt(40, 40);
    tr.seedAll([{ id: 'object', box }, { id: 'guide', box, allowAlias: true }], 100);
    expect(tr.get('object')).not.toBeNull();
    expect(tr.get('guide')).not.toBeNull();
    tr.clear();
    tr.seedAll([{ id: 'first', box }, { id: 'second', box }], 101);
    expect(tr.get('first')).toBeNull();
    expect(tr.get('second')).toBeNull();
    expect(tr.canPlace(101, 101)).toBe(false);
  });

  it('keeps an overlay on a stationary target during a camera-only pan', () => {
    const tr = new AnchorTracker();
    const box = boxAt(75, 60);
    const overlay: Scene = [{ kind: 'region', box, tone: 'guide', anchor: 'target' }];
    tr.push(cameraFrame(0, 0), 100);
    expect(tr.seed('target', box, 100)).toBe(true);
    expect(tr.seed('reference', boxAt(14, 14), 100)).toBe(true);

    const targetStart = centre(box);
    const referenceStart = centre(boxAt(14, 14));
    for (let i = 1; i <= 8; i++) {
      const now = 100 + i * 100;
      tr.push(cameraFrame(2 * i, i), now);
      const shown = resolveScene(overlay, tr, now, 100);
      expect(shown).toHaveLength(1);
      const target = centre(tr.get('target')!.box);
      const reference = centre(tr.get('reference')!.box);
      const expected = centre(boxAt(75 - 2 * i, 60 - i));
      expect(Math.abs(target.x - expected.x)).toBeLessThan(2);
      expect(Math.abs(target.y - expected.y)).toBeLessThan(2);
      expect(Math.abs(target.x - reference.x - (targetStart.x - referenceStart.x))).toBeLessThan(2);
      expect(Math.abs(target.y - reference.y - (targetStart.y - referenceStart.y))).toBeLessThan(2);
      const region = shown[0];
      if (region?.kind !== 'region') throw new Error('Expected a tracked region');
      const drawn = centre(region.box);
      expect(Math.abs(drawn.x - expected.x)).toBeLessThan(2);
      expect(Math.abs(drawn.y - expected.y)).toBeLessThan(2);
    }
  });

  it('hides the lost target through occlusion and reappearance until reseeded from fresh evidence', () => {
    const tr = new AnchorTracker();
    const marker = ([y0, x0, y1, x1]: ReturnType<typeof boxAt>): Scene => [
      { kind: 'marker', at: [(y0 + y1) / 2, (x0 + x1) / 2], tone: 'guide', anchor: 'target' },
    ];
    const before = boxAt(75, 60);
    tr.push(cameraFrame(0, 0), 100);
    expect(tr.seed('target', before, 100)).toBe(true);
    expect(tr.seed('reference', boxAt(14, 14), 100)).toBe(true);
    const overlay = placeScene(marker(before), (a) => !!tr.get(a), true);
    expect(resolveScene(overlay, tr, 100, 100)).toHaveLength(1);

    tr.push(cameraFrame(2, 1, true), 200);
    expect(tr.get('reference')).not.toBeNull();
    expect(resolveScene(overlay, tr, 200, 100)).toEqual([]);
    tr.push(cameraFrame(4, 2, true), 300);
    expect(resolveScene(overlay, tr, 300, 100)).toEqual([]);

    tr.push(cameraFrame(6, 3), 400);
    expect(resolveScene(overlay, tr, 400, 100)).toEqual([]);
    expect(tr.seed('target', before, 100)).toBe(false);
    expect(resolveScene(overlay, tr, 400, 100)).toEqual([]);

    const after = boxAt(69, 57);
    expect(tr.seed('target', after, 400)).toBe(true);
    const fresh = placeScene(marker(after), (a) => !!tr.get(a), true);
    expect(resolveScene(fresh, tr, 400, 400)).toMatchObject(marker(after));
  });

  it('hides tracked and static overlays when video stalls, and requires a fresh look after a gap', () => {
    const tr = new AnchorTracker();
    const box = boxAt(40, 40);
    const overlay: Scene = [
      { kind: 'region', box, tone: 'guide', anchor: 'part' },
      { kind: 'marker', at: [500, 500], tone: 'guide' },
      { kind: 'badge', text: 'Looks done', tone: 'success' },
      { kind: 'badge', text: 'Show the work area', tone: 'caution' },
    ];
    tr.push(frame(40, 40), 100);
    expect(tr.seed('part', box, 100)).toBe(true);
    tr.push(frame(42, 40), 200);
    expect(resolveScene(overlay, tr, 250, 100)).toHaveLength(4);
    expect(resolveScene(overlay, tr, 800, 100)).toEqual([overlay[3]]);

    tr.push(frame(46, 40), 900);
    expect(tr.get('part')).toBeNull();
    expect(tr.seed('part', box, 100)).toBe(false);
    expect(resolveScene(overlay, tr, 950, 100)).toEqual([overlay[3]]);
    expect(tr.seed('part', boxAt(46, 40), 900)).toBe(true);
    expect(resolveScene(overlay, tr, 950, 900)).toHaveLength(4);

    tr.push(frame(40, 40), 850);
    expect(resolveScene(overlay, tr, 1450, 900)).toEqual([overlay[3]]);
  });

  it('expires old guidance even if fresh video frames keep arriving', () => {
    const tr = new AnchorTracker();
    const overlay: Scene = [{ kind: 'marker', at: [500, 500], tone: 'guide' }];
    const sample = frame(40, 40);
    for (let t = 100; t <= 10_300; t += 300) tr.push(sample, t);
    expect(resolveScene(overlay, tr, 10_310, 100)).toEqual([]);
  });

  it('follows a moving part from the analysed frame to now, then frame by frame', () => {
    const tr = new AnchorTracker();
    for (let i = 0; i <= 10; i++) tr.push(frame(30 + i * 2, 30 + i), i * 100);
    // Gemini answered about the frame at t=200 (patch at 34,32); the patch has moved on since.
    expect(tr.seed('panel', boxAt(34, 32), 200)).toBe(true);
    let c = centre(tr.get('panel')!.box);
    expect(Math.abs(c.x - (50 + SIZE / 2))).toBeLessThan(1.5);
    expect(Math.abs(c.y - (40 + SIZE / 2))).toBeLessThan(1.5);
    for (let i = 11; i <= 20; i++) tr.push(frame(30 + i * 2, 30 + i), i * 100);
    c = centre(tr.get('panel')!.box);
    expect(Math.abs(c.x - (70 + SIZE / 2))).toBeLessThan(2);
    expect(Math.abs(c.y - (50 + SIZE / 2))).toBeLessThan(2);
    expect(tr.get('panel')!.confidence).toBeGreaterThan(0.5);
  });

  it('a plain part follows its textured parent, scaled, and is dropped when the parent is lost', () => {
    const tr = new AnchorTracker();
    for (let i = 0; i <= 5; i++) tr.push(frame(30 + i * 2, 30), i * 100);
    // Parent seeded about t=100 (patch at 32,30); the part is a 10×10 box in its top-left quarter.
    expect(tr.seed('hand', boxAt(32, 30), 100)).toBe(true);
    const part = [(32 / H) * 1000, (34 / W) * 1000, (42 / H) * 1000, (44 / W) * 1000] as [number, number, number, number];
    expect(tr.seedWithin('finger', 'hand', part, 100)).toBe(true);
    for (let i = 6; i <= 12; i++) tr.push(frame(30 + i * 2, 30), i * 100);
    const c = centre(tr.get('finger')!.box);
    expect(Math.abs(c.x - (39 + 22))).toBeLessThan(2); // moved with the parent: +22 px
    expect(Math.abs(c.y - 37)).toBeLessThan(2);
    expect(tr.get('finger')!.origin).toEqual(part);
    tr.push(frame(54, 30, false), 1300);
    expect(tr.get('finger')).toBeNull();
  });

  it('a part on a parent is refused or dropped when its own look changes (it moved)', () => {
    const tr = new AnchorTracker();
    const changed = (px: number) => {
      const f = frame(px, 30);
      for (let y = 32; y < 42; y++) for (let x = px + 2; x < px + 12; x++) f[y * W + x] = (x + y) % 2 ? 250 : 5;
      return f;
    };
    for (let i = 0; i <= 3; i++) tr.push(frame(30, 30), i * 100);
    expect(tr.seed('hand', boxAt(30, 30), 100)).toBe(true);
    const part = [(32 / H) * 1000, (32 / W) * 1000, (42 / H) * 1000, (42 / W) * 1000] as [number, number, number, number];
    expect(tr.seedWithin('finger', 'hand', part, 100)).toBe(true);
    tr.push(changed(30), 400);
    expect(tr.get('finger')).toBeNull();
    expect(tr.get('hand')).not.toBeNull();
    // Already changed when the answer arrives: not placed at all.
    expect(tr.seedWithin('finger', 'hand', part, 100)).toBe(false);
    expect(tr.seedWithin('x', 'nobody', part, 100)).toBe(false);
  });

  it('is lost, not guessed, when the part disappears', () => {
    const tr = new AnchorTracker();
    tr.push(frame(40, 40), 0);
    expect(tr.seed('a', boxAt(40, 40), 0)).toBe(true);
    tr.push(frame(40, 40, false), 100);
    expect(tr.get('a')).toBeNull();
  });

  it('refuses a box with nothing to follow, or a frame no longer kept', () => {
    const tr = new AnchorTracker(W, H, { historyMs: 1000 });
    for (let i = 0; i <= 30; i++) tr.push(frame(40, 40), i * 100);
    expect(tr.seed('flat', boxAt(100, 0), 3000)).toBe(false); // flat background only
    expect(tr.seed('old', boxAt(40, 40), 500)).toBe(false); // frame dropped from history
    expect(tr.seed('ok', boxAt(40, 40), 2900)).toBe(true);
  });

  it('a new answer replaces the anchor', () => {
    const tr = new AnchorTracker();
    tr.push(frame(40, 40), 0);
    tr.seed('a', boxAt(40, 40), 0);
    expect(tr.seed('a', boxAt(100, 0), 0)).toBe(false);
    expect(tr.get('a')).toBeNull();
  });
});
