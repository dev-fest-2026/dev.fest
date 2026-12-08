import { describe, expect, it } from 'vitest';
import { THUMB_H, THUMB_W } from './change';
import { EvidenceBuffer } from './evidence';

const NEW = 0.0025;
/** A scene with a part at position k (k < 0: no part); each k is a visibly different state. */
function state(k: number, noise = 0) {
  const t = new Float32Array(THUMB_W * THUMB_H);
  let s = 7 + k;
  for (let i = 0; i < t.length; i++) {
    const x = i % THUMB_W;
    const y = Math.floor(i / THUMB_W);
    s = (s * 16807) % 2147483647;
    t[i] = ((x * 7 + y * 13) % 120) + (k >= 0 && x >= 6 + k * 10 && x < 12 + k * 10 && y >= 12 && y < 32 ? 90 : 0);
    t[i]! += noise * ((s / 2147483647) * 2 - 1);
  }
  return t;
}

describe('EvidenceBuffer', () => {
  it('keeps a frame only when the picture shows something new, at most every 0.8 s', () => {
    const b = new EvidenceBuffer();
    b.clear(state(-1));
    expect(b.wants(0, state(-1, 6), NEW)).toBe(false); // same picture, sensor noise
    expect(b.wants(0, state(0), NEW)).toBe(true);
    b.add({ frame: 'a', at: 0, thumb: state(0) });
    expect(b.wants(500, state(1), NEW)).toBe(false); // too soon
    expect(b.wants(900, state(0, 6), NEW)).toBe(false); // nothing new since the last kept frame
    expect(b.wants(900, state(1), NEW)).toBe(true);
  });

  it('holds at most 4, dropping the frame most like its predecessor (before, during, after survive)', () => {
    const b = new EvidenceBuffer();
    b.clear(state(-1));
    b.add({ frame: 's0', at: 0, thumb: state(0) });
    b.add({ frame: 's1', at: 1000, thumb: state(1) });
    b.add({ frame: 's1-again', at: 2000, thumb: state(1, 4) }); // almost the same as s1
    b.add({ frame: 's2', at: 3000, thumb: state(2) });
    b.add({ frame: 's3', at: 4000, thumb: state(3) });
    expect(b.take(5000, null, NEW).map((f) => f.frame)).toEqual(['s0', 's1', 's2', 's3']);
    expect(b.size).toBe(0);
  });

  it('leaves out a kept frame that looks like the current one, and times the rest', () => {
    const b = new EvidenceBuffer();
    b.clear(state(-1));
    b.add({ frame: 'a', at: 1000, thumb: state(0) });
    b.add({ frame: 'b', at: 2000, thumb: state(1) });
    expect(b.take(4000, state(1, 4), NEW)).toEqual([{ frame: 'a', secondsAgo: 3 }]);
    // The look's frame is the new reference: the same picture is not kept again.
    expect(b.wants(9000, state(1), NEW)).toBe(false);
  });
});
