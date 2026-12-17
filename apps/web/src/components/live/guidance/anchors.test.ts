import { describe, expect, it } from 'vitest';
import { AnchorTracker, TRACK_H, TRACK_W } from './anchors';

import { resolveScene } from './layout';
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

// Grid box [ymin, xmin, ymax, xmax] of the patch at (px, py).
const boxAt = (px: number, py: number) => [(py / H) * 1000, (px / W) * 1000, ((py + SIZE) / H) * 1000, ((px + SIZE) / W) * 1000] as [number, number, number, number];
const centre = (b: number[]) => ({ x: ((b[1]! + b[3]!) / 2 / 1000) * W, y: ((b[0]! + b[2]!) / 2 / 1000) * H });

describe('AnchorTracker', () => {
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
