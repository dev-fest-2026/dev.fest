import { describe, expect, it } from 'vitest';
import { EvidenceBuffer } from './evidence';

describe('EvidenceBuffer', () => {
  it('keeps a frame when the scene settles, and at most one per 1.5 s while it moves', () => {
    const b = new EvidenceBuffer();
    expect(b.wants(0, false, false)).toBeNull();
    expect(b.wants(0, true, false)).toBe('moving');
    b.add({ frame: 'a', at: 0, reason: 'moving' });
    expect(b.wants(1000, true, false)).toBeNull();
    expect(b.wants(1500, true, false)).toBe('moving');
    expect(b.wants(1100, false, true)).toBe('settled');
  });

  it('holds at most 4, dropping moving frames before settled ones', () => {
    const b = new EvidenceBuffer();
    b.add({ frame: 's1', at: 0, reason: 'settled' });
    b.add({ frame: 'm1', at: 1, reason: 'moving' });
    b.add({ frame: 's2', at: 2, reason: 'settled' });
    b.add({ frame: 'm2', at: 3, reason: 'moving' });
    b.add({ frame: 's3', at: 4, reason: 'settled' });
    expect(b.take(10).map((f) => f.frame)).toEqual(['s1', 's2', 'm2', 's3']);
    expect(b.size).toBe(0);
  });

  it('leaves out frames taken after the last movement (same picture as the current frame)', () => {
    const b = new EvidenceBuffer();
    b.add({ frame: 'a', at: 1000, reason: 'moving' });
    b.add({ frame: 'b', at: 2000, reason: 'settled' });
    expect(b.take(4000, 1600)).toEqual([{ frame: 'a', secondsAgo: 3 }]);
  });
});
