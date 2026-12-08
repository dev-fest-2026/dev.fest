import type { PerceptionModelOutput, StepMemory } from '@guidelens/shared';
import type { VisionStep } from '../vision/vision-input.js';
import { decide } from './decide.js';

const step: VisionStep = {
  id: 'step-2',
  title: 'Raise the index finger',
  instruction: 'Extend only the index finger.',
  expectedResult: 'Thumb and index extended, others folded.',
  requiredObjects: ['Hand'],
  criteria: [
    {
      id: 'c1',
      type: 'object',
      condition: 'Index finger extended',
      mandatory: true,
    },
    {
      id: 'c2',
      type: 'position',
      condition: 'Middle, ring and little fingers folded',
      mandatory: true,
    },
  ],
  commonMistakes: [{ id: 'x1', text: 'Lowering the thumb' }],
  previousStep: { title: 'Raise the thumb', expectedResult: 'Thumb extended' },
  nextStep: {
    title: 'Raise the middle finger',
    instruction: 'Extend the middle finger.',
  },
};

const frame = (
  over: Partial<PerceptionModelOutput> = {},
): PerceptionModelOutput => ({
  visibility: 'GOOD',
  objects: [
    { label: 'hand', presence: 'PRESENT', box2d: [100, 200, 800, 700] },
  ],
  criteria: [
    { criterionId: 'c1', status: 'NOT_YET', evidence: 'index folded' },
    { criterionId: 'c2', status: 'SATISFIED', evidence: 'folded' },
  ],
  activity: 'IDLE',
  stepStarted: true,
  observedState: 'Thumb up, other fingers folded',
  change: null,
  mistake: null,
  viewRequest: null,
  ...over,
});
const statuses = (c1: string, c2: string) => [
  { criterionId: 'c1', status: c1 as never, evidence: '' },
  { criterionId: 'c2', status: c2 as never, evidence: '' },
];
const premature = {
  kind: 'PREMATURE' as const,
  mistakeId: null,
  evidence: 'middle finger raised',
  certainty: 'CLEAR' as const,
  correction: 'Lower the middle finger',
};

/** Runs frames in order the way the heartbeat does, carrying the memory. */
function run(frames: PerceptionModelOutput[], confirmations = 2) {
  let memory: StepMemory | null = null;
  return frames.map((f) => {
    const d = decide(step, f, memory, confirmations);
    memory = d.result.memory;
    return d.result;
  });
}

describe('decide (observation phases)', () => {
  it('unfinished work is in progress, never a mistake', () => {
    const [r] = run([frame({ activity: 'WORKING', stepStarted: false })]);
    expect(r).toMatchObject({
      phase: 'IN_PROGRESS',
      message: null,
      mistake: null,
    });
  });

  it('not started: silent at first, one reminder at the threshold, not repeated', () => {
    // c2 (kept from the previous step) already holds: that alone is not progress
    const idle = frame({
      stepStarted: false,
      criteria: statuses('NOT_YET', 'SATISFIED'),
    });
    const r = run([idle, idle, idle]);
    expect(r.map((x) => x.phase)).toEqual([
      'NOT_STARTED',
      'NOT_STARTED',
      'NOT_STARTED',
    ]);
    expect(r.map((x) => x.message)).toEqual([
      null,
      'To start: Extend only the index finger.',
      null,
    ]);
  });

  it('corrects a mistake only after consecutive confirmation, once', () => {
    const wrong = frame({ mistake: premature });
    const r = run([wrong, wrong, wrong]);
    expect(r.map((x) => x.phase)).toEqual([
      'IN_PROGRESS',
      'MISTAKE',
      'MISTAKE',
    ]);
    expect(r.map((x) => x.message)).toEqual([
      null,
      'Lower the middle finger',
      null,
    ]);
    expect(r[1]!.mistake).toMatchObject({ kind: 'PREMATURE' });
  });

  it('a mistake seen while moving needs one more look; a still look then confirms it', () => {
    const wrong = frame({ mistake: premature });
    const moving = decide(step, wrong, null, 1, true).result;
    expect(moving).toMatchObject({ phase: 'IN_PROGRESS', message: null });
    expect(moving.memory.streak).toEqual({ key: 'PREMATURE:', count: 1, confirmed: false });
    const still = decide(step, wrong, moving.memory, 1, false).result;
    expect(still).toMatchObject({ phase: 'MISTAKE', message: 'Lower the middle finger' });
    // A still frame alone still corrects at once with one confirmation.
    expect(decide(step, wrong, null, 1, false).result.phase).toBe('MISTAKE');
    // Readiness is not held back by movement (it never corrects anyone).
    const done = frame({ criteria: statuses('SATISFIED', 'SATISFIED') });
    expect(decide(step, done, null, 1, true).result.phase).toBe('READY_TO_VERIFY');
  });

  it('a single glitch frame does not correct (streak resets)', () => {
    const wrong = frame({ mistake: premature });
    expect(
      run([wrong, frame({ activity: 'WORKING' }), wrong]).map((x) => x.phase),
    ).toEqual(['IN_PROGRESS', 'IN_PROGRESS', 'IN_PROGRESS']);
  });

  it('the threshold is configurable', () => {
    expect(run([frame({ mistake: premature })], 1)[0]!.phase).toBe('MISTAKE');
    const wrong = frame({ mistake: premature });
    expect(run([wrong, wrong, wrong], 3).map((x) => x.phase)).toEqual([
      'IN_PROGRESS',
      'IN_PROGRESS',
      'MISTAKE',
    ]);
  });

  it('unexpected mistakes need one more confirmation; POSSIBLE ones never correct', () => {
    const odd = frame({
      mistake: {
        kind: 'UNEXPECTED',
        mistakeId: null,
        evidence: 'two hands',
        certainty: 'CLEAR',
        correction: 'Use one hand',
      },
    });
    expect(run([odd, odd, odd]).map((x) => x.phase)).toEqual([
      'IN_PROGRESS',
      'IN_PROGRESS',
      'MISTAKE',
    ]);
    const maybe = frame({ mistake: { ...premature, certainty: 'POSSIBLE' } });
    expect(run([maybe, maybe, maybe]).every((x) => x.phase !== 'MISTAKE')).toBe(
      true,
    );
  });

  it('a KNOWN mistake with an unknown id is treated as unexpected', () => {
    const fake = frame({
      mistake: {
        kind: 'KNOWN',
        mistakeId: 'x9',
        evidence: 'thumb down',
        certainty: 'CLEAR',
        correction: '',
      },
    });
    const r = run([fake, fake, fake]);
    expect(r[2]).toMatchObject({
      phase: 'MISTAKE',
      mistake: { kind: 'UNEXPECTED', mistakeId: null },
    });
  });

  it('a known mistake falls back to its text when the model gives no correction', () => {
    const known = frame({
      mistake: {
        kind: 'KNOWN',
        mistakeId: 'x1',
        evidence: 'thumb folded',
        certainty: 'CLEAR',
        correction: '',
      },
    });
    expect(run([known, known])[1]).toMatchObject({
      phase: 'MISTAKE',
      message: 'Lowering the thumb',
    });
  });

  it('a violated mandatory criterion is a mistake candidate', () => {
    const v = frame({ criteria: statuses('SATISFIED', 'VIOLATED') });
    expect(run([v, v])[1]).toMatchObject({
      phase: 'MISTAKE',
      message: 'Check this: Middle, ring and little fingers folded',
    });
  });

  it('ready to verify only when every mandatory criterion holds in consecutive frames', () => {
    const done = frame({ criteria: statuses('SATISFIED', 'SATISFIED') });
    const r = run([done, done]);
    expect(r.map((x) => x.phase)).toEqual(['IN_PROGRESS', 'READY_TO_VERIFY']);
    expect(r[1]!.message).toContain('Check my step');
  });

  it('a missing or hidden criterion is uncertain, never ready', () => {
    const hidden = frame({
      criteria: [{ criterionId: 'c1', status: 'SATISFIED', evidence: '' }],
    });
    const r = run([hidden, hidden]);
    expect(r.map((x) => x.phase)).toEqual(['UNCERTAIN', 'UNCERTAIN']);
    expect(r[1]!.message).toBe('Show the whole work area to the camera.');
  });

  it('hidden while working is in progress (hands in the way)', () => {
    expect(
      run([
        frame({
          activity: 'WORKING',
          criteria: statuses('NOT_VISIBLE', 'SATISFIED'),
        }),
      ])[0]!.phase,
    ).toBe('IN_PROGRESS');
  });

  it('drops invalid boxes and unknown objects; reports the action only with a previous observation', () => {
    const f = frame({
      objects: [
        { label: 'Hand', presence: 'PRESENT', box2d: [500, 100, 400, 300] },
        { label: 'Laptop', presence: 'PRESENT', box2d: [1, 1, 2, 2] },
      ],
      change: 'index finger raised',
    });
    const [first, second] = run([f, f]);
    expect(first!.highlights).toEqual([]);
    expect(first!.change).toBeNull();
    expect(second!.change).toBe('index finger raised');
  });

  it('treats "none" or "nothing changed" as no action, not as an action to show', () => {
    // Seen from gemini-3.5-flash-lite in the clip evals (PERCEPTION-EVALUATION.md).
    for (const said of ['none', 'None.', 'null', 'nothing changed', 'Nothing changed.', 'Nothing changed since the previous observation.', 'No change', 'no visible change']) {
      const [, second] = run([frame(), frame({ change: said })]);
      expect(second!.change).toBeNull();
    }
    const [, real] = run([frame(), frame({ change: 'none of the fingers moved, the thumb lowered' })]);
    expect(real!.change).toBe('none of the fingers moved, the thumb lowered');
  });

  it('ignores memory from another step', () => {
    const wrong = frame({ mistake: premature });
    const other = decide(step, wrong, null).result.memory;
    expect(
      decide(step, wrong, { ...other, stepId: 'step-1' }).result.phase,
    ).toBe('IN_PROGRESS');
  });
});
