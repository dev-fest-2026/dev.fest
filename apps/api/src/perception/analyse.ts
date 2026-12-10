import {
  judgeModelSchema,
  partsReportSchema,
  type JudgeModelOutput,
  type PartsReport,
  type PerceptionModelOutput,
  type StepMemory,
} from '@guidelens/shared';
import type {
  GeminiService,
  StructuredResult,
} from '../gemini/gemini.service.js';
import {
  imagePart,
  visionParts,
  type VisionImage,
  type VisionStep,
} from '../vision/vision-input.js';
import {
  JUDGE_SYSTEM_INSTRUCTION,
  judgeContextText,
  PARTS_SYSTEM_INSTRUCTION,
  partsContextText,
} from './prompts.js';

const JUDGE_CACHE_MAX = 500;

/** An earlier keyframe since the last observation and how long before the current frame it was taken. */
export interface EarlierFrame {
  image: VisionImage;
  secondsAgo: number;
}

/**
 * One observation of one live frame, in two stages (docs/spatial-guidance §20):
 * 1. the frame (and earlier keyframes) without the step: each part's visible state, evidence first;
 * 2. the step judged from that part report as text, with the previous observation.
 * Run 2 showed one call that sees both the frame and the expected result reporting the expected
 * state; the split keeps the expectation away from the eyes. decide() validates the merged answer.
 */
export async function analyseFrame(
  gemini: Pick<GeminiService, 'generateStructured'>,
  step: VisionStep,
  frame: VisionImage,
  // Reference images show the step done: kept away from stage 1 for the same reason.
  _references: VisionImage[],
  memory: StepMemory | null,
  earlier: EarlierFrame[] = [],
  judgeCache?: Map<string, JudgeModelOutput>,
): Promise<StructuredResult<PerceptionModelOutput>> {
  const parts = visionParts(
    partsContextText(step),
    [],
    frame,
    'Current camera frame (report this one; put boxes on this one):',
  );
  // Oldest first, inserted before the current frame's label and image.
  const ordered = [...earlier].sort((a, b) => b.secondsAgo - a.secondsAgo);
  parts.splice(
    parts.length - 2,
    0,
    ...ordered.flatMap((e, i) => [
      {
        text: `Earlier frame ${i + 1} of ${ordered.length}, ${e.secondsAgo.toFixed(1)} s before the current frame (evidence of the action only):`,
      },
      imagePart(e.image),
    ]),
  );
  const seen = await gemini.generateStructured({
    job: 'observe',
    systemInstruction: PARTS_SYSTEM_INSTRUCTION,
    parts,
    schema: partsReportSchema,
    temperature: 0,
    // A look older than ~10 s is stale guidance: fail fast, the next look comes anyway.
    timeoutMs: 10_000,
    retry: false,
  });
  return judgeParts(gemini, step, seen, memory, judgeCache);
}

/**
 * Stage 2, shared by /observe and the Live observer (whose session reports the parts): the step is
 * judged from the part report as text, then merged into the observation decide() validates.
 */
export async function judgeParts(
  gemini: Pick<GeminiService, 'generateStructured'>,
  step: VisionStep,
  seen: StructuredResult<PartsReport>,
  memory: StepMemory | null,
  judgeCache?: Map<string, JudgeModelOutput>,
): Promise<StructuredResult<PerceptionModelOutput>> {
  const previous = memory?.stepId === step.id ? memory : null;
  // Stage 2 only reads text: the same states on the same step get the same judgement, so a scene
  // that has not changed costs one call per look, not two. Keyed by the states in report order, not
  // by wording ("pinky" / "little finger" vary between looks of the same hand).
  const key = `${step.id}|${previous ? 'after' : 'first'}|${stateKey(seen.data)}|${seen.data.change ?? ''}|${seen.data.visibility}`;
  const cached = judgeCache?.get(key);
  const judged = cached
    ? { data: cached, model: seen.model, latencyMs: 0, fallback: false, tokens: { prompt: 0, output: 0 } }
    : await gemini.generateStructured({
        job: 'observe',
        systemInstruction: JUDGE_SYSTEM_INSTRUCTION,
        parts: [{ text: judgeContextText(step, seen.data) }],
        schema: judgeModelSchema,
        temperature: 0,
        timeoutMs: 8_000,
        retry: false,
      });
  if (judgeCache && !cached) {
    judgeCache.set(key, judged.data);
    if (judgeCache.size > JUDGE_CACHE_MAX) judgeCache.delete(judgeCache.keys().next().value!);
  }
  return {
    data: mergeLook(seen.data, judged.data, step),
    model: seen.model === judged.model ? seen.model : `${seen.model}+${judged.model}`,
    latencyMs: seen.latencyMs + judged.latencyMs,
    fallback: seen.fallback || judged.fallback,
    tokens: seen.tokens && judged.tokens && {
      prompt: seen.tokens.prompt + judged.tokens.prompt,
      output: seen.tokens.output + judged.tokens.output,
    },
  };
}

const norm = (s: string) => s.toLowerCase().replace(/\bthe\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Where a named target is, from the part report: the part with that name (exact first, else one
 * name containing the other), or a required object. CLEAR only when nothing similar sits beside it:
 * a whole object, or the only reported part of its object. Unknown names are not placed.
 */
export function locate(report: PartsReport, target: string) {
  const t = norm(target);
  if (!t) return null;
  const named = report.parts.filter((p) => norm(p.part) === t);
  const loose = named.length ? named : report.parts.filter((p) => norm(p.part).includes(t) || t.includes(norm(p.part)));
  if (loose.length === 1) {
    const p = loose[0]!;
    const siblings = report.parts.filter((q) => norm(q.object) === norm(p.object)).length;
    return { target: p.part, point: p.point, box2d: p.box2d, certainty: siblings > 1 ? ('POSSIBLE' as const) : ('CLEAR' as const), sure: p.sure };
  }
  if (loose.length > 1) return null; // ambiguous name: no graphic is better than a wrong one
  const object = report.objects.find((o) => norm(o.label) === t);
  if (!object?.box2d || object.box2d.length !== 4) return null;
  const [y0, x0, y1, x1] = object.box2d as [number, number, number, number];
  return { target: object.label, point: [(y0 + y1) / 2, (x0 + x1) / 2], box2d: object.box2d, certainty: 'CLEAR' as const, sure: true };
}

/** The report's states in order (object, state, sure), without part names. */
export function stateKey(report: PartsReport): string {
  return [
    ...report.objects.map((o) => `${norm(o.label)}=${o.presence}`),
    ...report.parts.map((p) => `${norm(p.object)}:${norm(p.state)}${p.sure ? '' : '?'}`),
  ].join(',');
}

/** The part states as one line: what the next look gets as the previous observation. */
export function describeParts(report: PartsReport): string {
  const byObject = new Map<string, string[]>();
  for (const p of report.parts) {
    const list = byObject.get(p.object) ?? [];
    list.push(`${p.part} ${p.state}${p.sure ? '' : ' (unsure)'}`);
    byObject.set(p.object, list);
  }
  const text = byObject.size
    ? [...byObject].map(([object, list]) => `${object}: ${list.join(', ')}`).join('; ')
    : report.objects.map((o) => `${o.label} ${o.presence.toLowerCase()}`).join(', ');
  return text.slice(0, 300);
}

/** Stage 1 + stage 2 as the one answer decide() expects; locations always come from stage 1. */
/**
 * Required objects the report does not show (not PRESENT, and no part of them seen surely). A
 * criterion about one of them cannot be judged from this look, whatever the judge answered: a tiny
 * part Flash Lite misses must not read as "not placed" (Arduino run 6: it cancelled Live's READY).
 */
function unseenObjects(seen: PartsReport, required: string[]): string[] {
  return required.filter((name) => {
    const n = norm(name);
    const present = seen.objects.some((o) => norm(o.label) === n && o.presence === 'PRESENT');
    const sure = seen.parts.some((p) => norm(p.object) === n && p.sure);
    return !present && !sure;
  });
}

export function mergeLook(
  seen: PartsReport,
  judged: JudgeModelOutput,
  step?: Pick<VisionStep, 'requiredObjects' | 'criteria'>,
): PerceptionModelOutput {
  const unseen = step ? unseenObjects(seen, step.requiredObjects).map(norm) : [];
  const conditions = new Map(step?.criteria.map((c) => [c.id, norm(c.condition)]) ?? []);
  const criteria = judged.criteria.map((c) =>
    c.status !== 'VIOLATED' && unseen.some((o) => conditions.get(c.criterionId)?.includes(o))
      ? { ...c, status: 'NOT_VISIBLE' as const }
      : c,
  );
  const place = (a: NonNullable<JudgeModelOutput['guide']> | null) => {
    if (!a) return null;
    const at = locate(seen, a.target);
    if (!at || !at.sure) return null;
    return { target: at.target, point: at.point, box2d: at.box2d, motion: a.motion, goal: null, certainty: at.certainty };
  };
  // The red marker goes on a part the judge called WRONG part by part. With several wrong at once
  // the same one is always chosen (by name), so consecutive looks agree and the two-look
  // confirmation can complete; once it is fixed, the next one is marked.
  const where = judged.mistake
    ? (judged.partChecks
        .filter((c) => c.status === 'WRONG')
        .sort((a, b) => norm(a.part).localeCompare(norm(b.part)))
        .map((c) => place({ target: c.part, motion: c.motion }))
        .find((p) => p !== null) ?? null)
    : null;
  return {
    visibility: seen.visibility,
    objects: seen.objects,
    criteria,
    activity: seen.activity,
    stepStarted: judged.stepStarted,
    observedState: describeParts(seen),
    change: seen.change,
    mistake: judged.mistake && {
      kind: judged.mistake.kind,
      mistakeId: judged.mistake.mistakeId,
      evidence: judged.mistake.evidence,
      certainty: judged.mistake.certainty,
      correction: judged.mistake.correction,
      where: where && { target: where.target, point: where.point, box2d: where.box2d, motion: where.motion, goal: null },
    },
    viewRequest: judged.viewRequest,
    // A guide with no movement tells the person nothing to do (seen on the Arduino video: "parts tray NONE").
    guide: judged.guide?.motion === 'NONE' ? null : place(judged.guide),
  };
}
