// Offline pixel-signal dump for a recorded clip (docs/visual-perception/PERCEPTION-EVALUATION.md):
// per 400 ms sample, the signals the heartbeat uses (mean motion, local motion) and the 6×8 regional
// change grid of suggestion B, between consecutive samples. No camera, no network.
//
//   SIGNALS_FRAMES=clip.frames.json SIGNALS_OUT=clip.signals.json \
//     npx vitest run --config scripts/vitest.replay.config.mts scripts/signals.replay.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { localMotion, motion, STRONG_PIXEL, THUMB_H, THUMB_W } from '../src/components/live/change';

const ROWS = 6;
const COLS = 8;

/** Share of strongly changed pixels per region (brightness offset removed, no shift). */
export function regionGrid(a: Float32Array, b: Float32Array): number[] {
  let offset = 0;
  for (let i = 0; i < a.length; i++) offset += b[i]! - a[i]!;
  offset /= a.length;
  const cells = new Array<number>(ROWS * COLS).fill(0);
  const cw = THUMB_W / COLS;
  const ch = THUMB_H / ROWS;
  for (let y = 0; y < THUMB_H; y++)
    for (let x = 0; x < THUMB_W; x++) {
      const d = b[y * THUMB_W + x]! - a[y * THUMB_W + x]! - offset;
      if (d > STRONG_PIXEL || d < -STRONG_PIXEL) cells[Math.floor(y / ch) * COLS + Math.floor(x / cw)]!++;
    }
  return cells.map((c) => c / (cw * ch));
}

/** Suggestion B's summary of a grid: how many regions changed and how concentrated the change is. */
export function gridStats(cells: number[], active = 0.1) {
  const total = cells.reduce((s, v) => s + v, 0);
  const sorted = [...cells].sort((x, y) => y - x);
  return {
    activeRegions: cells.filter((v) => v > active).length,
    // Share of all change that sits in the 4 most changed regions (1 = very local).
    top4: total ? sorted.slice(0, 4).reduce((s, v) => s + v, 0) / total : 0,
    meanChange: total / cells.length,
  };
}

it('dumps signals', () => {
  if (!process.env.SIGNALS_FRAMES) return;
  const clip = JSON.parse(readFileSync(process.env.SIGNALS_FRAMES, 'utf8')) as { frames: { t: number; thumb: number[] }[] };
  const th = clip.frames.map((f) => Float32Array.from(f.thumb));
  const rows = th.slice(1).map((cur, k) => {
    const prev = th[k]!;
    return {
      t: clip.frames[k + 1]!.t,
      motion: +motion(cur, prev).toFixed(2),
      localMotion: +localMotion(cur, prev).toFixed(4),
      ...gridStats(regionGrid(prev, cur)),
    };
  });
  if (process.env.SIGNALS_OUT) writeFileSync(process.env.SIGNALS_OUT, JSON.stringify(rows));
});
