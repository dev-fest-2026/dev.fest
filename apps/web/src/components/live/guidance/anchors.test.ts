import { describe, expect, it } from 'vitest';
import { AnchorTracker, TRACK_H, TRACK_W } from './anchors';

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
