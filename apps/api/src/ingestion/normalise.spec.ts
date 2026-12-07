import type { WorkflowDraft } from '@guidelens/shared';
import { normaliseDraft } from './normalise.js';

type DraftStep = WorkflowDraft['steps'][number];
const draftStep = (patch: Partial<DraftStep> = {}): DraftStep => ({
  title: 'Attach side panel',
  instruction: 'Attach panel B to panel A with two cams.',
  expectedResult: 'Panel B stands upright on panel A.',
  requiredObjects: ['Panel A', 'Panel B', 'panel a'],
  requiredTools: [],
  verificationCriteria: [{ type: 'position', condition: 'Panel B is on the left edge of panel A', mandatory: true }],
  manualChecks: ['Cams are tight'],
  commonMistakes: ['Panel B upside down'],
  referencePage: 3,
  dependsOnSteps: [],
  ...patch,
});
const draft = (steps: DraftStep[], unknowns: string[] = []): WorkflowDraft => ({
  summary: ' A small shelf. ',
  parts: [],
  steps,
  unknowns,
});

describe('normaliseDraft', () => {
  it('assigns ids, positions and criterion ids; cleans lists', () => {
    const { steps, summary } = normaliseDraft(draft([draftStep(), draftStep()]));
    expect(summary).toBe('A small shelf.');
    expect(steps.map((s) => s.position)).toEqual([1, 2]);
    expect(new Set(steps.map((s) => s.id)).size).toBe(2);
    expect(steps[0]!.verificationCriteria[0]!.id).toBe('c1');
    expect(steps[0]!.requiredObjects).toEqual(['Panel A', 'Panel B']);
  });

  it('keeps a rule in manualChecks only when the model repeats it in commonMistakes', () => {
    const { steps } = normaliseDraft(
      draft([draftStep({ manualChecks: ['Cams are tight'], commonMistakes: [' cams are TIGHT ', 'Panel B upside down'] })]),
    );
    expect(steps[0]!.manualChecks).toEqual(['Cams are tight']);
    expect(steps[0]!.commonMistakes).toEqual(['Panel B upside down']);
  });

  it('defaults a dependency to the previous step and maps step numbers to ids', () => {
    const { steps } = normaliseDraft(draft([draftStep(), draftStep(), draftStep({ dependsOnSteps: [1] })]));
    expect(steps[0]!.dependsOn).toEqual([]);
    expect(steps[1]!.dependsOn).toEqual([steps[0]!.id]);
    expect(steps[2]!.dependsOn).toEqual([steps[0]!.id]);
  });

  it('drops forward or invalid dependencies and reports them as unknowns', () => {
    const { steps, unknowns } = normaliseDraft(
      draft([draftStep({ dependsOnSteps: [2] }), draftStep({ dependsOnSteps: [2] })], ['Colour of cams unclear']),
    );
    expect(steps[0]!.dependsOn).toEqual([]);
    expect(steps[1]!.dependsOn).toEqual([steps[0]!.id]);
    expect(unknowns).toEqual([
      'Colour of cams unclear',
      'Step 1 referred to step 2 as a prerequisite; the reference was dropped',
      'Step 2 referred to step 2 as a prerequisite; the reference was dropped',
    ]);
  });

  it('drops empty steps and criteria, nulls invalid pages, never trusts model numbering', () => {
    const { steps } = normaliseDraft(
      draft([
        draftStep({ title: ' ', instruction: ' ' }),
        draftStep({
          referencePage: 0,
          expectedResult: ' ',
          verificationCriteria: [
            { type: 'object', condition: '  ', mandatory: true },
            { type: 'quantity', condition: 'Two cams', mandatory: false },
          ],
        }),
      ]),
    );
    expect(steps).toHaveLength(1);
    expect(steps[0]!.position).toBe(1);
    expect(steps[0]!.referencePage).toBeNull();
    expect(steps[0]!.expectedResult).toBeNull();
    expect(steps[0]!.verificationCriteria).toEqual([{ id: 'c1', type: 'quantity', condition: 'Two cams', mandatory: false }]);
  });
});
