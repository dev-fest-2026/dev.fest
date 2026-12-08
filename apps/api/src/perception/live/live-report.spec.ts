import { describe, expect, it } from 'vitest';
import { acceptReport, FrameGate, liveToolDeclaration } from './live-report.js';

const valid = {
  visibility: 'GOOD',
  objects: [{ label: 'hand', presence: 'PRESENT', box2d: null }],
  criteria: [{ criterionId: 'c1', status: 'NOT_YET', evidence: 'fist closed' }],
  activity: 'WORKING',
  stepStarted: true,
  observedState: 'thumb raised',
  change: 'thumb raised',
  mistake: null,
  viewRequest: null,
};
const ctx = { requestedGeneration: 1, currentGeneration: 1, requestedAt: 0, now: 1000, maxAgeMs: 5000 };

describe('acceptReport', () => {
  it('accepts a valid fresh report', () => {
    expect(acceptReport(valid, ctx).ok).toBe(true);
  });
  it('rejects a report for a previous step', () => {
    expect(acceptReport(valid, { ...ctx, currentGeneration: 2 })).toMatchObject({ ok: false, reason: 'STALE_STEP' });
  });
  it('rejects a late report', () => {
    expect(acceptReport(valid, { ...ctx, now: 9000 })).toMatchObject({ ok: false, reason: 'TOO_OLD' });
  });
  it('rejects an out-of-enum value (Live returned "WAITING" in the experiment)', () => {
    expect(acceptReport({ ...valid, activity: 'WAITING' }, ctx)).toMatchObject({ ok: false, reason: 'INVALID' });
  });
});

describe('liveToolDeclaration', () => {
  it('exposes the existing perception contract as JSON Schema', () => {
    const d = liveToolDeclaration();
    expect(d.name).toBe('report_observation');
    expect(d.parametersJsonSchema).toMatchObject({ type: 'object' });
    expect(d.parametersJsonSchema).not.toHaveProperty('$schema');
  });
});

describe('FrameGate', () => {
  it('sends nothing for a still scene and respects the gap', () => {
    const g = new FrameGate({ minFrameGapMs: 3000, minPromptGapMs: 3000 });
    expect(g.sendFrame(0, false, false)).toBe(false);
    expect(g.sendFrame(0, true, false)).toBe(true);
    expect(g.sendFrame(1000, true, false)).toBe(false); // dropped, not queued
    expect(g.sendFrame(3000, false, true)).toBe(true);
  });
  it('keeps at most one unanswered prompt', () => {
    const g = new FrameGate({ minFrameGapMs: 0, minPromptGapMs: 0 });
    expect(g.prompt(0)).toBe(true);
    expect(g.prompt(5000)).toBe(false);
    g.settle();
    expect(g.prompt(5000)).toBe(true);
  });
});
