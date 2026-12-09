import type {
  CriterionStatus,
  ObservationPhase,
  ObservationResult,
  PerceptionModelOutput,
  SpatialPart,
  StepMemory,
} from '@guidelens/shared';
import type { VisionStep } from '../vision/vision-input.js';

/**
 * How many observations in a row must agree before a mistake is corrected or the step is called
 * ready. Higher = fewer false corrections, slower guidance. Unexpected (unlisted) mistakes need one
 * more. Configurable (OBSERVE_CONFIRMATIONS); tuned with scripts/eval-vision.mjs --confirm.
 */
export const DEFAULT_CONFIRMATIONS = 2;

export interface Decision {
  result: ObservationResult;
  /** The phase this frame alone suggests, before confirmation (used by the evaluation). */
  candidate: ObservationPhase;
}

type Box = [number, number, number, number];
const norm = (text: string) => text.trim().toLowerCase();
/** "none", "no change", "nothing changed"…: the model saying there was no action, not naming one. */
const NO_CHANGE =
  /^(?:none|null|n\/a|unchanged|no action|(?:nothing(?: has)?(?: visibly)? changed|no(?: visible)? changes?)(?: since [^.]*)?)\.?$/i;

function validBox(box: number[] | null): Box | null {
  if (!box || box.length !== 4 || !box.every(Number.isFinite)) return null;
  const [y0, x0, y1, x1] = box.map(Math.round) as Box;
  const inRange = [y0, x0, y1, x1].every((v) => v >= 0 && v <= 1000);
  return inRange && y0 < y1 && x0 < x1 ? [y0, x0, y1, x1] : null;
}

type Point = [number, number];
function validPoint(p: number[] | null | undefined): Point | null {
  if (!p || p.length !== 2 || !p.every(Number.isFinite)) return null;
  const [y, x] = p.map(Math.round) as Point;
  return y >= 0 && y <= 1000 && x >= 0 && x <= 1000 ? [y, x] : null;
}

/**
 * A located part (the guide's target, or a mistake's wrong part), kept only when it can be drawn: a named target with a valid
 * box (the point defaults to the box centre, a point outside the box is not trusted). The part acted
 * on belongs to one of the step's objects, so its centre must lie inside one of their boxes (10 %
 * margin): a "finger" placed on a face, or a part on the wrong object, is dropped.
 */
/** The guide's part, with how surely it can be told apart from similar neighbours (unknown = POSSIBLE). */
function usableGuide(raw: PerceptionModelOutput['guide'], objects: { box2d: Box }[]): ObservationResult['guide'] {
  const part = usablePart(raw, objects);
  return part && { ...part, certainty: raw?.certainty === 'CLEAR' ? 'CLEAR' : 'POSSIBLE' };
}

function usablePart(raw: PerceptionModelOutput['guide'] | NonNullable<PerceptionModelOutput['mistake']>['where'], objects: { box2d: Box }[]): SpatialPart | null {
  const box = raw && raw.target.trim() ? validBox(raw.box2d) : null;
  if (!raw || !box) return null;
  const cy = (box[0] + box[2]) / 2;
  const cx = (box[1] + box[3]) / 2;
  const onObject = objects.some(({ box2d: [y0, x0, y1, x1] }) => {
    const my = (y1 - y0) * 0.1;
    const mx = (x1 - x0) * 0.1;
    return cy >= y0 - my && cy <= y1 + my && cx >= x0 - mx && cx <= x1 + mx;
  });
  if (!onObject) return null;
  const given = validPoint(raw.point);
  // A point on (or outside) the box edge is usually a copied corner, not a place on the part.
  const inside = given && given[0] > box[0] && given[0] < box[2] && given[1] > box[1] && given[1] < box[3];
  return {
    target: raw.target.trim(),
    box2d: box,
    point: inside ? given : [Math.round((box[0] + box[2]) / 2), Math.round((box[1] + box[3]) / 2)],
    motion: raw.motion,
    goal: validPoint(raw.goal),
  };
}

/** Keeps only a mistake the step can support; a KNOWN id that does not exist becomes UNEXPECTED. */
function usableMistake(
  raw: PerceptionModelOutput['mistake'],
  step: VisionStep,
) {
  if (!raw || raw.certainty !== 'CLEAR' || !raw.evidence.trim()) return null;
  const known =
    raw.kind === 'KNOWN'
      ? step.commonMistakes.find((m) => m.id === raw.mistakeId)
      : undefined;
  if (raw.kind === 'KNOWN' && known)
    return {
      kind: 'KNOWN' as const,
      mistakeId: known.id,
      evidence: raw.evidence,
      fix: raw.correction.trim() || known.text,
    };
  if (raw.kind === 'PREMATURE' && step.nextStep)
    return {
      kind: 'PREMATURE' as const,
      mistakeId: null,
      evidence: raw.evidence,
      fix: raw.correction.trim() || `Not yet: finish "${step.title}" first.`,
    };
  return {
    kind: 'UNEXPECTED' as const,
    mistakeId: null,
    evidence: raw.evidence,
    fix: raw.correction.trim() || 'Check this step again.',
  };
}

/**
 * Turns one model observation into a phase for the heartbeat. Pure and deterministic.
 * An unfinished step is never a mistake: correction needs an explicit mistake or a VIOLATED
 * criterion, confirmed over consecutive observations. Never approves anything.
 */
/** Streaks that wait for confirmation before anything is said: readiness and mistakes. */
const GATED_KEY = /^(READY$|KNOWN:|PREMATURE:|UNEXPECTED:|VIOLATED:|PART:)/;

export function decide(
  step: VisionStep,
  raw: PerceptionModelOutput,
  memory: StepMemory | null,
  confirmations = DEFAULT_CONFIRMATIONS,
  /** The frame was taken while the scene was moving: a mistake in it needs one more look. */
  moving = false,
): Decision {
  const previous = memory?.stepId === step.id ? memory : null;
  const n = Math.max(1, Math.floor(confirmations));

  const required = new Map(step.requiredObjects.map((o) => [norm(o), o]));
  const highlights = raw.objects.flatMap((o) => {
    const label = required.get(norm(o.label));
    const box = validBox(o.box2d);
    return label && box && o.presence === 'PRESENT'
      ? [{ label, box2d: box }]
      : [];
  });

  const answered = new Map<string, CriterionStatus>();
  for (const c of raw.criteria)
    if (!answered.has(c.criterionId)) answered.set(c.criterionId, c.status);
  // A criterion without an answer is treated as not visible, never as satisfied.
  const statuses = Object.fromEntries(
    step.criteria.map((c) => [c.id, answered.get(c.id) ?? 'NOT_VISIBLE']),
  ) as Record<string, CriterionStatus>;
  const mandatory = step.criteria.filter((c) => c.mandatory);
  const mistake = usableMistake(raw.mistake, step);
  const violated = mandatory.find((c) => statuses[c.id] === 'VIOLATED');
  const said = raw.change?.trim() ?? '';
  const change = previous && said && !NO_CHANGE.test(said) ? said : null;

  let candidate: ObservationPhase;
  let key: string | null;
  let needed = n;
  let message = '';
  if (mistake) {
    candidate = 'MISTAKE';
    // Two looks naming the same wrong part agree even when they label the mistake differently
    // (e.g. KNOWN, then PREMATURE): the part is what the red marker shows.
    const part = raw.mistake?.where?.target?.trim().toLowerCase();
    key = part ? `PART:${part}` : `${mistake.kind}:${mistake.mistakeId ?? ''}`;
    if (mistake.kind === 'UNEXPECTED') needed = n + 1;
    if (moving) needed += 1;
    message = mistake.fix;
  } else if (violated) {
    candidate = 'MISTAKE';
    key = `VIOLATED:${violated.id}`;
    if (moving) needed += 1;
    message = `Check this: ${violated.condition}`;
  } else if (
    raw.visibility === 'POOR' ||
    (raw.activity !== 'WORKING' &&
      mandatory.some((c) => statuses[c.id] === 'NOT_VISIBLE'))
  ) {
    candidate = 'UNCERTAIN';
    key = 'UNSEEN';
    message =
      raw.viewRequest?.trim() || 'Show the whole work area to the camera.';
  } else if (
    mandatory.length > 0 &&
    mandatory.every((c) => statuses[c.id] === 'SATISFIED')
  ) {
    candidate = 'READY_TO_VERIFY';
    key = 'READY';
    message = 'Looks done. Tap "Check my step".';
  } else if (raw.stepStarted || raw.activity === 'WORKING' || change) {
    // Criteria kept from earlier steps are already satisfied at the start, so they don't count as progress.
    candidate = 'IN_PROGRESS';
    key = null;
  } else {
    candidate = 'NOT_STARTED';
    key = 'IDLE';
    message = `To start: ${step.instruction}`;
  }

  // A look that cannot see the step's part neither confirms nor cancels a pending "looks done" or
  // mistake: the streak waits for a look that can see (Arduino run 6: Flash Lite, blind to a tiny
  // part, reset Live's READY every time). Nothing is said meanwhile; the person keeps working.
  const pending = previous?.streak;
  if (key === 'UNSEEN' && pending && !pending.confirmed && GATED_KEY.test(pending.key)) {
    return {
      candidate,
      result: {
        stepId: step.id,
        phase: 'IN_PROGRESS',
        message: null,
        highlights,
        mistake: null,
        observedState: raw.observedState.trim(),
        change,
        guide: null,
        memory: {
          stepId: step.id,
          observations: previous.observations + 1,
          lastState: previous.lastState,
          lastCriteria: previous.lastCriteria,
          streak: pending,
        },
      },
    };
  }
  const same = key !== null && previous?.streak?.key === key ? previous.streak : null;
  const count = same ? same.count + 1 : 1;
  const confirmed = count >= needed;
  // Mistakes and readiness wait for confirmation; until then the person is simply working.
  const gated = candidate === 'MISTAKE' || candidate === 'READY_TO_VERIFY';
  const phase: ObservationPhase =
    gated && count < needed ? 'IN_PROGRESS' : candidate;

  return {
    candidate,
    result: {
      stepId: step.id,
      phase,
      // Said once, on the observation that first reaches the threshold; not repeated while it lasts.
      message: key !== null && confirmed && !same?.confirmed ? message : null,
      highlights,
      mistake:
        phase === 'MISTAKE' && mistake
          ? {
              kind: mistake.kind,
              mistakeId: mistake.mistakeId,
              evidence: mistake.evidence,
              // Located only for a model-reported mistake (a violated criterion has no place).
              where: usablePart(raw.mistake?.where, highlights),
            }
          : null,
      observedState: raw.observedState.trim(),
      change,
      // Only while the person still has to act; never while a mistake or readiness is being confirmed.
      guide: candidate === 'NOT_STARTED' || candidate === 'IN_PROGRESS' ? usableGuide(raw.guide, highlights) : null,
      memory: {
        stepId: step.id,
        observations: (previous?.observations ?? 0) + 1,
        lastState: raw.observedState.trim().slice(0, 300),
        lastCriteria: statuses,
        streak: key !== null ? { key, count, confirmed } : null,
      },
    },
  };
}
