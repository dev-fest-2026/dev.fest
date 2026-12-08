import { describe, expect, it } from 'vitest';
import type { PerceptionModelOutput } from '@guidelens/shared';
import { acceptReport, guardCriteria, liveToolDeclaration } from './live-report.js';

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

describe('acceptReport', () => {
  it('accepts a valid fresh report', () => {
    expect(acceptReport(valid, 1000, 5000).ok).toBe(true);
  });
  it('rejects a late report', () => {
    expect(acceptReport(valid, 9000, 5000)).toMatchObject({ ok: false, reason: 'TOO_OLD' });
  });
  it('rejects an out-of-enum value (Live returned "WAITING" in the experiment)', () => {
    expect(acceptReport({ ...valid, activity: 'WAITING' }, 0, 5000)).toMatchObject({ ok: false, reason: 'INVALID' });
  });
  it('rejects a missing field', () => {
    const { criteria: _c, ...rest } = valid;
    expect(acceptReport(rest, 0, 5000)).toMatchObject({ ok: false, reason: 'INVALID' });
  });
});

describe('guardCriteria', () => {
  const base = valid as PerceptionModelOutput;
  it('downgrades SATISFIED whose own evidence says it does not hold', () => {
    const r = guardCriteria({ ...base, criteria: [{ criterionId: 'c2', status: 'SATISFIED', evidence: 'The index finger is not raised.' }] });
    expect(r.report.criteria[0]!.status).toBe('NOT_VISIBLE');
    expect(r.flags).toEqual(['NEGATED_EVIDENCE:c2']);
  });
  it('keeps SATISFIED with positive evidence (closed fingers can be part of the condition)', () => {
    const r = guardCriteria({ ...base, criteria: [{ criterionId: 'c2', status: 'SATISFIED', evidence: 'Index raised, other fingers closed.' }] });
    expect(r.flags).toEqual([]);
    expect(r.report.criteria[0]!.status).toBe('SATISFIED');
  });
  it('treats VIOLATED during ongoing work as unfinished, not a mistake', () => {
    const r = guardCriteria({ ...base, activity: 'WORKING', criteria: [{ criterionId: 'c1', status: 'VIOLATED', evidence: 'thumb down' }] });
    expect(r.report.criteria[0]!.status).toBe('NOT_YET');
    expect(r.flags).toEqual(['VIOLATED_WHILE_WORKING:c1']);
  });
  it('keeps VIOLATED on a settled scene', () => {
    const r = guardCriteria({ ...base, activity: 'IDLE', criteria: [{ criterionId: 'c1', status: 'VIOLATED', evidence: 'thumb down' }] });
    expect(r.report.criteria[0]!.status).toBe('VIOLATED');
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
