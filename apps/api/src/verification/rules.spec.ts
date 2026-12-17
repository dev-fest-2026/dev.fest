import type {
  VerificationCriterion,
  VerificationModelOutput,
} from '@guidelens/shared';
import { judge } from './rules.js';

const criteria: VerificationCriterion[] = [
  { id: 'c1', type: 'object', condition: 'Thumb extended', mandatory: true },
  {
    id: 'c2',
    type: 'position',
    condition: 'Other fingers folded',
    mandatory: true,
  },
  {
    id: 'c3',
    type: 'outcome',
    condition: 'Plain background',
    mandatory: false,
  },
];
const check = (
  criterionId: string,
  result: 'PASS' | 'FAIL' | 'UNCERTAIN',
  confidence = 0.9,
) => ({
  criterionId,
  result,
  evidence: 'seen',
  confidence,
});
const output = (
  checks: ReturnType<typeof check>[],
  correctiveInstruction: string | null = null,
): VerificationModelOutput => ({
  checks,
  correctiveInstruction,
});

describe('judge (verification rule engine)', () => {
  it('holds malformed mandatory answers and invalid thresholds', () => {
    const pass = check('c1', 'PASS');
    const fail = check('c1', 'FAIL');
    const other = check('c2', 'PASS');
    for (const answers of [[{ ...pass, evidence: ' ' }, other], [pass, fail, other], [fail, pass, other]]) {
      expect(judge(criteria, output(answers)).outcome).toBe('INSUFFICIENT_EVIDENCE');
    }
    expect(judge(criteria, output([pass, other]), { minConfidence: NaN }).outcome).toBe('INSUFFICIENT_EVIDENCE');
  });

  it('approves only when every mandatory criterion passes clearly', () => {
    const r = judge(
      criteria,
      output([check('c1', 'PASS'), check('c2', 'PASS'), check('c3', 'FAIL')]),
    );
    expect(r.outcome).toBe('APPROVED');
  });

  it('requires a primary model to approve while still reporting a fallback failure', () => {
    expect(
      judge(criteria, output([check('c1', 'PASS'), check('c2', 'PASS')]), { fallback: true }),
    ).toMatchObject({
      outcome: 'INSUFFICIENT_EVIDENCE',
      message: expect.stringContaining('Try again'),
    });
    expect(
      judge(criteria, output([check('c1', 'PASS'), check('c2', 'FAIL')]), { fallback: true }),
    ).toMatchObject({ outcome: 'REJECTED' });
  });

  it('rejects on a mandatory FAIL, using the corrective instruction', () => {
    const r = judge(
      criteria,
      output(
        [check('c1', 'PASS'), check('c2', 'FAIL')],
        'Fold the index finger',
      ),
    );
    expect(r).toMatchObject({
      outcome: 'REJECTED',
      message: 'Fold the index finger',
    });
  });

  it('a FAIL wins over an UNCERTAIN', () => {
    expect(
      judge(criteria, output([check('c1', 'UNCERTAIN'), check('c2', 'FAIL')]))
        .outcome,
    ).toBe('REJECTED');
  });

  it('asks for a better photo on UNCERTAIN or a low-confidence PASS', () => {
    expect(
      judge(criteria, output([check('c1', 'PASS'), check('c2', 'UNCERTAIN')]))
        .outcome,
    ).toBe('INSUFFICIENT_EVIDENCE');
    const low = judge(
      criteria,
      output([check('c1', 'PASS', 0.4), check('c2', 'PASS')]),
    );
    expect(low).toMatchObject({
      outcome: 'INSUFFICIENT_EVIDENCE',
      message: expect.stringContaining('Thumb extended'),
    });
  });

  it('never turns a missing answer or an unknown id into a PASS', () => {
    const r = judge(
      criteria,
      output([check('c1', 'PASS'), check('c9', 'PASS')]),
    );
    expect(r.outcome).toBe('INSUFFICIENT_EVIDENCE');
    expect(r.checks.map((c) => c.criterionId)).toEqual(['c1', 'c2', 'c3']);
    expect(r.checks[1]).toMatchObject({ result: 'UNCERTAIN', confidence: 0 });
  });

  it('cannot approve a step without mandatory criteria', () => {
    expect(judge([criteria[2]!], output([check('c3', 'PASS')])).outcome).toBe(
      'INSUFFICIENT_EVIDENCE',
    );
  });
});
