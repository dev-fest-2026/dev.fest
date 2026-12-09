// Offline check of the change detector (PERCEPTION-EVALUATION.md): pairs of still samples 5 s apart,
// with or without a marked action between them; which share of each is called "changed"?
//   PAIRS_DIR=<dir with frames-<clip>.json and <clip>.marks.json> PAIRS_CLIPS=clip1,clip2 PAIRS_OUT=pairs.json \n//     npx vitest run --config scripts/vitest.replay.config.mts scripts/pairs.replay.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { changedShare, localMotion, motion, tolerantChangedShare, type Thumb } from '../src/components/live/change';

it('pairs', () => {
  const list = process.env.PAIRS_CLIPS;
  if (!list) return;
  const out: Record<string, unknown> = {};
  for (const name of list.split(',')) {
    const dir = process.env.PAIRS_DIR!;
    const clip = JSON.parse(readFileSync(`${dir}/frames-${name}.json`, 'utf8')) as { frames: { t: number; thumb: number[] }[] };
    const marks = JSON.parse(readFileSync(`${dir}/${name}.marks.json`, 'utf8')) as { start: number; end: number }[];
    const th: Thumb[] = clip.frames.map((f) => Float32Array.from(f.thumb));
    const t = clip.frames.map((f) => f.t);
    const inAction = (x: number) => marks.some((m) => x >= m.start - 0.4 && x <= m.end + 0.4);
    // still = low mean motion to the previous sample (local tremor allowed)
    const still = (i: number) => i > 0 && motion(th[i]!, th[i - 1]!) < 8 && !inAction(t[i]!);
    const rows: { a: number; b: number; action: boolean; plain: number; tolerant: number }[] = [];
    for (let i = 1; i < th.length; i += 2) {
      const j = th.findIndex((_, k) => t[k]! >= t[i]! + 5);
      if (j < 0 || !still(i) || !still(j)) continue;
      const action = marks.some((m) => m.start >= t[i]! && m.end <= t[j]!);
      const partial = marks.some((m) => (m.start < t[i]! && m.end > t[i]!) || (m.start < t[j]! && m.end > t[j]!));
      if (partial) continue;
      rows.push({ a: t[i]!, b: t[j]!, action, plain: changedShare(th[i]!, th[j]!), tolerant: tolerantChangedShare(th[i]!, th[j]!) });
    }
    const tremor = th.slice(1).map((x, k) => localMotion(x, th[k]!)).filter((_, k) => still(k + 1));
    out[name] = { rows, tremorLocalMotion: tremor };
  }
  writeFileSync(process.env.PAIRS_OUT!, JSON.stringify(out));
});
