import { EMPTY_STEP_KNOWLEDGE } from '@guidelens/shared';
import { blockingMessages, lintWorkflow, type LintStep } from './workflow-lint.js';

const step = (position: number, patch: Partial<LintStep> = {}): LintStep => ({
  ...EMPTY_STEP_KNOWLEDGE,
  id: `s${position}`,
  position,
  instruction: `Do step ${position}`,
  expectedResult: `Step ${position} done`,
  referencePage: 1,
  verificationCriteria: [{ id: 'c1', type: 'outcome', condition: 'Part attached', mandatory: true }],
  ...patch,
});
const noSource = { sourcePageCount: null };

describe('lintWorkflow', () => {
  it('accepts a complete workflow', () => {
    expect(lintWorkflow([step(1), step(2, { dependsOn: ['s1'] })], { sourcePageCount: 4 })).toEqual([]);
  });

  it('blocks an empty workflow and steps without instruction or mandatory criterion', () => {
    expect(blockingMessages(lintWorkflow([], noSource))).toEqual(['Add at least one step']);
    const issues = lintWorkflow(
      [
        step(1, { instruction: '  ' }),
        step(2, { verificationCriteria: [{ id: 'c1', type: 'object', condition: 'x', mandatory: false }] }),
      ],
      noSource,
    );
    expect(blockingMessages(issues)).toEqual([
      'Step 1 has no instruction',
      'Step 2 needs at least one mandatory verification criterion',
    ]);
  });

  it('blocks dependencies on missing, same or later steps (no cycles possible)', () => {
    const issues = lintWorkflow(
      [step(1, { dependsOn: ['s2'] }), step(2, { dependsOn: ['gone', 's2'] })],
      noSource,
    );
    expect(blockingMessages(issues)).toEqual([
      'Step 1 can only depend on earlier steps (not step 2)',
      'Step 2 depends on a step that no longer exists',
      'Step 2 can only depend on earlier steps (not step 2)',
    ]);
  });

  it('blocks duplicate criterion ids', () => {
    const c = { id: 'c1', type: 'object' as const, condition: 'x', mandatory: true };
    expect(blockingMessages(lintWorkflow([step(1, { verificationCriteria: [c, c] })], noSource))).toEqual([
      'Step 1 has duplicate criterion ids',
    ]);
  });

  it('warns (without blocking) about missing results, page references and model unknowns', () => {
    const issues = lintWorkflow(
      [step(1, { expectedResult: null, referencePage: null }), step(2, { referencePage: 9 })],
      { sourcePageCount: 4, unknowns: ['Screw length not given'] },
    );
    expect(blockingMessages(issues)).toEqual([]);
    expect(issues.map((i) => i.message)).toEqual([
      'Step 1 has no expected result',
      'Step 1 has no manual page reference',
      'Step 2 cites page 9, but the manual has 4 pages',
      'Unclear in the manual: Screw length not given',
    ]);
  });

  it('asks for expert review when a fallback model drafted the steps', () => {
    const [issue] = lintWorkflow([step(1)], { ...noSource, fallbackModel: 'gemini-x-lite' });
    expect(issue).toMatchObject({ severity: 'warning', stepPosition: null });
    expect(issue!.message).toMatch(/^Drafted by the backup model \(gemini-x-lite\)/);
  });

  it('does not ask for page references when the task has no manual', () => {
    expect(lintWorkflow([step(1, { referencePage: null })], noSource)).toEqual([]);
  });
});
