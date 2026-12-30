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
  it('a look that cannot see the part neither confirms nor cancels a pending "looks done"', () => {
    const ready = frame({ criteria: statuses('SATISFIED', 'SATISFIED') });
    const unseen = frame({ criteria: statuses('NOT_VISIBLE', 'NOT_VISIBLE') });
    const [first, held, done] = run([ready, unseen, ready]);
    expect(first!.memory.streak).toEqual({ key: 'READY', count: 1, confirmed: false });
    expect(held!).toMatchObject({ phase: 'UNCERTAIN', message: 'Show the whole work area to the camera.', highlights: [], guide: null });
    expect(held!.memory.streak).toEqual({ key: 'READY', count: 1, confirmed: false });
    expect(done!).toMatchObject({ phase: 'READY_TO_VERIFY', message: 'Looks done. Tap "Check my step".' });
    // A look that sees the step not done still cancels it.
    expect(run([ready, frame(), ready])[2]!.phase).toBe('IN_PROGRESS');
  });

  it('asks for better evidence during a pending mistake without counting the unclear look', () => {
    const wrong = frame({ mistake: { ...premature, where: null } });
    const unseen = frame({ criteria: statuses('NOT_VISIBLE', 'NOT_VISIBLE'), viewRequest: 'Show the target and its label together.' });
    const [first, held, repeated, confirmed] = run([wrong, unseen, unseen, wrong]);
    expect(first!.phase).toBe('IN_PROGRESS');
    for (const r of [held, repeated]) {
      expect(r).toMatchObject({
        phase: 'UNCERTAIN', message: 'Show the target and its label together.', guide: null, mistake: null, highlights: [],
      });
      expect(r!.memory.streak).toEqual(first!.memory.streak);
    }
    expect(confirmed!.phase).toBe('MISTAKE');
  });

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

describe('decide: spatial guide (advisory)', () => {
  const guide = {
    target: 'index finger',
    point: [300, 450],
    box2d: [250, 400, 500, 500],
    motion: 'RAISE' as const,
    goal: [120, 450],
  };

  it('passes a drawable guide through while the person still has to act', () => {
    const [r] = run([frame({ guide })]);
    expect(r!.phase).toBe('IN_PROGRESS');
    expect(r!.guide).toEqual({ target: 'index finger', box2d: [250, 400, 500, 500], point: [300, 450], motion: 'RAISE', goal: [120, 450], certainty: 'POSSIBLE' });
  });

  it('keeps the guide certainty only when the model says CLEAR (unknown = POSSIBLE)', () => {
    expect(run([frame({ guide: { ...guide, certainty: 'CLEAR' } })])[0]!.guide!.certainty).toBe('CLEAR');
    expect(run([frame({ guide: { ...guide, certainty: 'POSSIBLE' } })])[0]!.guide!.certainty).toBe('POSSIBLE');
  });

  it('defaults the point to the box centre and drops a bad goal', () => {
    const [r] = run([frame({ guide: { ...guide, point: [900, 900], goal: [2000, 5] } })]);
    expect(r!.guide).toMatchObject({ point: [375, 450], goal: null });
  });

  it('drops a guide without a usable box or target', () => {
    expect(run([frame({ guide: { ...guide, box2d: null } })])[0]!.guide).toBeNull();
    expect(run([frame({ guide: { ...guide, target: ' ' } })])[0]!.guide).toBeNull();
    expect(run([frame({ guide: null })])[0]!.guide).toBeNull();
    expect(run([frame()])[0]!.guide).toBeNull(); // older answers without the field
  });

  it('shows no guide while a mistake or readiness is being confirmed', () => {
    const mistake = run([frame({ guide, mistake: premature })]);
    expect(mistake[0]!.phase).toBe('IN_PROGRESS'); // gated: not yet confirmed
    expect(mistake[0]!.guide).toBeNull();
    const ready = run([frame({ guide, criteria: statuses('SATISFIED', 'SATISFIED') })]);
    expect(ready[0]!.guide).toBeNull();
  });
});

describe('decide: guide point on the box edge', () => {
  it('is replaced by the box centre (a copied corner, not a place on the part)', () => {
    const [r] = run([frame({ guide: { target: 'middle finger', point: [472, 667], box2d: [472, 398, 591, 667], motion: 'RAISE', goal: null } })]);
    expect(r!.guide!.point).toEqual([532, 533]);
  });
});

describe('decide: guide must sit on one of the step objects', () => {
  it('drops a target placed off every object box (e.g. a finger on the face)', () => {
    const onFace = { target: 'middle finger', point: [285, 584], box2d: [189, 458, 358, 683], motion: 'RAISE' as const, goal: null };
    const hand = [{ label: 'hand', presence: 'PRESENT' as const, box2d: [400, 250, 900, 650] }];
    expect(run([frame({ objects: hand, guide: onFace })])[0]!.guide).toBeNull();
    expect(run([frame({ objects: [{ label: 'hand', presence: 'NOT_VISIBLE', box2d: null }], guide: { ...onFace, box2d: [500, 300, 600, 400], point: [550, 350] } })])[0]!.guide).toBeNull();
    expect(run([frame({ objects: hand, guide: { ...onFace, box2d: [500, 300, 600, 400], point: [550, 350] } })])[0]!.guide).not.toBeNull();
  });
});

describe('decide: mistake location (advisory)', () => {
  const where = { target: 'middle finger', point: [300, 500], box2d: [200, 450, 450, 550], motion: 'LOWER' as const, goal: [500, 500] };
  const wrong = { ...premature, where };

  it('is given only once the mistake is confirmed, on the wrong part, with the fix', () => {
    const [first, second] = run([frame({ mistake: wrong }), frame({ mistake: wrong })]);
    expect(first!.mistake).toBeNull(); // still being confirmed
    expect(second!.phase).toBe('MISTAKE');
    expect(second!.mistake!.where).toEqual({ target: 'middle finger', box2d: [200, 450, 450, 550], point: [300, 500], motion: 'LOWER', goal: [500, 500] });
    expect(second!.guide).toBeNull();
  });

  it('two looks at the same wrong part agree even with different labels; a different part does not', () => {
    const known = { ...wrong, kind: 'KNOWN' as const, mistakeId: 'x1' };
    const [first, second] = run([frame({ mistake: known }), frame({ mistake: wrong })]);
    expect(first!.memory.streak?.key).toBe('PART:middle finger');
    expect(second!.phase).toBe('MISTAKE');
    const other = { ...wrong, where: { ...where, target: 'ring finger' } };
    expect(run([frame({ mistake: wrong }), frame({ mistake: other })])[1]!.phase).not.toBe('MISTAKE');
  });

  it('is null when it cannot be drawn or lies off the step objects', () => {
    const off = { ...wrong, where: { ...where, box2d: [0, 900, 50, 1000], point: [20, 950] } };
    expect(run([frame({ mistake: off }), frame({ mistake: off })])[1]!.mistake!.where).toBeNull();
    const none = { ...premature, where: null };
    expect(run([frame({ mistake: none }), frame({ mistake: none })])[1]!.mistake!.where).toBeNull();
    expect(run([frame({ mistake: premature }), frame({ mistake: premature })])[1]!.mistake!.where).toBeNull();
  });
});
