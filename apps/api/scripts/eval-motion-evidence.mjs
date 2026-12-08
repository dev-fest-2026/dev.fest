// EXPERIMENT (docs/visual-perception/EXPERIMENT-MEDIAPIPE.md): does optical-flow motion evidence help
// Gemini recognise actions? A controlled A/B on the heartbeat's own look frames from a replayed clip.
//
//   1. Export looks in the browser: /dev/replay?clip=/replay/<clip>.webm&modes=flow&export=1
//      (writes apps/web/public/replay/ab/<clip>.json: frames, flow motion summaries, action marks)
//   2. npx nest build, then (key from the env file, never printed):
//      node --env-file=.env.development.local scripts/eval-motion-evidence.mjs \
//        --ab ../web/public/replay/ab/clip2-finger.json --save motion-ab-clip2.json
//   Re-score without calls: --from motion-ab-clip2.json
//
// Both arms use the same frame, step, model, temperature 0 and the real decide() with memory carried
// look to look. Arm B adds one field, motionSinceLastLook, and one rule saying how to use it. Nothing in
// the API changes.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    ab: { type: 'string' },
    from: { type: 'string' },
    save: { type: 'string' },
    step: { type: 'string', default: 'step-2' },
    cases: { type: 'string', default: '../../docs/visual-perception/finger-cases.json' },
    delay: { type: 'string', default: '0' }, // ms between calls, for per-minute limits (Flash: 5 RPM)
  },
});
if (!args.ab) {
  console.error('Usage: --ab <export.json> [--from <results.json>] [--save <results.json>] [--step step-2]');
  process.exit(2);
}

const { decide, DEFAULT_CONFIRMATIONS } = await import('../dist/perception/decide.js');
const { OBSERVE_SYSTEM_INSTRUCTION, OBSERVE_PROMPT_VERSION, observeContextText } = await import('../dist/perception/prompts.js');
const { visionParts } = await import('../dist/vision/vision-input.js');
const { perceptionModelSchema } = await import('@guidelens/shared');

const exp = JSON.parse(readFileSync(args.ab, 'utf8'));
const fixture = JSON.parse(readFileSync(args.cases, 'utf8'));
const cache = args.from ? JSON.parse(readFileSync(args.from, 'utf8')).answers ?? {} : {};

function visionStep(id) {
  const i = fixture.steps.findIndex((s) => s.id === id);
  const s = fixture.steps[i], prev = fixture.steps[i - 1], next = fixture.steps[i + 1];
  return {
    id: s.id, title: s.title, instruction: s.instruction, expectedResult: s.expectedResult,
    requiredObjects: s.requiredObjects, criteria: s.verificationCriteria,
    commonMistakes: s.commonMistakes.map((text, k) => ({ id: `x${k + 1}`, text })),
    previousStep: prev ? { title: prev.title, expectedResult: prev.expectedResult } : null,
    nextStep: next ? { title: next.title, instruction: next.instruction } : null,
  };
}
const step = visionStep(args.step);

// Flow runs on 160×120 frames; express everything relative to the frame so the model needs no units.
const FLOW_W = 160;
const dirWord = ({ x, y }) => {
  if (Math.hypot(x, y) < 1) return null;
  const h = x > 0 ? 'right' : 'left', v = y > 0 ? 'down' : 'up';
  return Math.abs(x) > 2 * Math.abs(y) ? h : Math.abs(y) > 2 * Math.abs(x) ? v : `${v}-${h}`;
};
/** The motion evidence as the model sees it (arm B only). */
function motionEvidence(m) {
  if (!m) return null;
  return {
    localMovementSeconds: +(m.activeMs / 1000).toFixed(1),
    localMovementAmount: +(m.path / FLOW_W).toFixed(2), // summed point speed, in frame widths
    mainDirection: dirWord(m.net),
    directionReversals: m.reversals,
    movingRegionBox: m.region && [m.region.y0, m.region.x0, m.region.y1, m.region.x1].map((v) => Math.round(v * 1000)),
    cameraMovement: +(m.cameraPath / FLOW_W).toFixed(2), // summed camera shift, in frame widths
  };
}
const MOTION_RULE = `
- motionSinceLastLook (when given) is measured on the device by optical flow between the previous observation and this frame: how long something other than the camera moved, how much, its main direction (image coordinates), how often it reversed, where it moved (box, same convention as yours), and how much the camera itself moved. Use it only as supporting evidence: it can tell an action that happened (for example movement in the hand region) from a view that only shifted (camera movement, no local movement). The frame decides what the state is; never report a change the frame does not support.`;

let gemini;
let calls = 0;
async function ask(key, withMotion, look, memory) {
  if (cache[key] && !cache[key].error) return cache[key]; // failed answers are asked again
  if (!gemini) {
    const { GeminiService } = await import('../dist/gemini/gemini.service.js');
    gemini = new GeminiService({ get: (k) => process.env[k] });
  }
  if (calls > 0 && Number(args.delay) > 0) await new Promise((r) => setTimeout(r, Number(args.delay)));
  calls++;
  const previous = memory?.stepId === step.id ? memory : null;
  let context = observeContextText(step, previous);
  if (withMotion) context = JSON.stringify({ ...JSON.parse(context), motionSinceLastLook: motionEvidence(look.motion) }, null, 1);
  const frame = { bytes: Buffer.from(look.jpeg.split(',')[1], 'base64'), mimeType: 'image/jpeg' };
  try {
    const { data, model, latencyMs } = await gemini.generateStructured({
      job: 'observe',
      systemInstruction: OBSERVE_SYSTEM_INSTRUCTION + (withMotion ? MOTION_RULE : ''),
      parts: visionParts(context, [], frame, 'Current camera frame (put boxes on this one):'),
      schema: perceptionModelSchema,
      temperature: 0,
      timeoutMs: 20_000,
    });
    cache[key] = { data, model, latencyMs };
  } catch (error) {
    cache[key] = { error: error.message };
  }
  return cache[key];
}

// Truth per look from the action marks: did an action end since the previous look; is one under way.
const truths = exp.looks.map((l, i) => {
  const prevAt = i ? exp.looks[i - 1].at : -Infinity;
  return {
    at: l.at,
    actionEnded: exp.actions.some((a) => a.end > prevAt && a.end <= l.at),
    midAction: exp.actions.some((a) => a.start <= l.at && l.at <= a.end),
  };
});

const arms = {};
for (const [arm, withMotion] of [['A_frame_only', false], ['B_with_motion', true]]) {
  let memory = null;
  const rows = [];
  for (const [i, look] of exp.looks.entries()) {
    const a = await ask(`${OBSERVE_PROMPT_VERSION}:${exp.name}:${args.step}:${arm}:${i}`, withMotion, look, memory);
    if (a.error) {
      rows.push({ ...truths[i], error: a.error.slice(0, 80) });
      continue;
    }
    const d = decide(step, a.data, memory, DEFAULT_CONFIRMATIONS);
    memory = d.result.memory;
    rows.push({
      ...truths[i],
      change: a.data.change && a.data.change.trim().toLowerCase() !== 'null' ? a.data.change : null, // the model sometimes writes "null"
      candidate: d.candidate,
      phase: d.result.phase,
      mistake: a.data.mistake ? `${a.data.mistake.kind}/${a.data.mistake.certainty}` : null,
      latencyMs: a.latencyMs,
      model: a.model,
    });
  }
  arms[arm] = rows;
}

const pct = (n, d) => (d ? `${n}/${d}` : '-');
const score = (rows) => {
  const ok = rows.filter((r) => !r.error);
  const act = ok.filter((r) => r.actionEnded), idle = ok.filter((r) => !r.actionEnded);
  return {
    answered: pct(ok.length, rows.length),
    actionsNamed: pct(act.filter((r) => r.change).length, act.length), // change reported when an action ended
    falseChanges: pct(idle.filter((r) => r.change).length, idle.length), // change reported with no action
    mistakeCandidates: ok.filter((r) => r.candidate === 'MISTAKE').length,
    midActionMistakes: ok.filter((r) => r.midAction && r.candidate === 'MISTAKE').length,
  };
};
const report = {
  clip: exp.name,
  step: args.step,
  looks: exp.looks.length,
  geminiCallsThisRun: calls,
  A_frame_only: score(arms.A_frame_only),
  B_with_motion: score(arms.B_with_motion),
};
console.log(JSON.stringify(report, null, 1));
console.table(
  exp.looks.map((l, i) => ({
    at: l.at.toFixed(1),
    truth: truths[i].actionEnded ? 'ACTION' : truths[i].midAction ? 'mid' : '-',
    motion: JSON.stringify(motionEvidence(l.motion)),
    A: arms.A_frame_only[i].error ? 'ERR' : arms.A_frame_only[i].change ?? '',
    B: arms.B_with_motion[i].error ? 'ERR' : arms.B_with_motion[i].change ?? '',
  })),
);
if (args.save) writeFileSync(args.save, JSON.stringify({ report, arms, answers: cache }, null, 1));
