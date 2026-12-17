// Measures what Gemini actually sees before the heartbeat and UI are built (perception plan V2).
// Runs the real code from dist/ (prompts, Gemini service with fallback, verification rule engine,
// observation decide()), so run `npx nest build` first.
//
//   Call Gemini once per photo/frame and save the raw answers (key from the env file, never printed):
//     node --env-file=.env.development.local scripts/eval-vision.mjs \
//       --cases ../../docs/visual-perception/finger-cases.json --save vision-results.json
//   Score saved answers again without any call (e.g. another confirmation threshold):
//     node scripts/eval-vision.mjs --cases ../../docs/visual-perception/finger-cases.json \
//       --from vision-results.json --confirm 3
//   Options: --mode verify|observe|both (default both), --only id1,id2
//
// Missing photos are skipped and listed, so a partial photo set can already be measured.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    cases: { type: 'string' },
    from: { type: 'string' },
    save: { type: 'string' },
    mode: { type: 'string', default: 'both' },
    confirm: { type: 'string' },
    only: { type: 'string' },
  },
});
if (!args.cases || !['verify', 'observe', 'both'].includes(args.mode)) {
  console.error('Usage: --cases <cases.json> [--from <results.json>] [--save <results.json>] [--mode verify|observe|both] [--confirm N] [--only ids]');
  process.exit(2);
}

const { decide, DEFAULT_CONFIRMATIONS } = await import('../dist/perception/decide.js');
const { analyseFrame } = await import('../dist/perception/analyse.js');
const { OBSERVE_PROMPT_VERSION } = await import('../dist/perception/prompts.js');
const { checkPhoto } = await import('../dist/verification/check.js');
const { judge } = await import('../dist/verification/rules.js');
const { VERIFY_PROMPT_VERSION } = await import('../dist/verification/prompts.js');

const fixture = JSON.parse(readFileSync(args.cases, 'utf8'));
const photoDir = resolve(dirname(args.cases), fixture.photos ?? 'photos');
const confirmations = Number(args.confirm ?? DEFAULT_CONFIRMATIONS);
const intervalMs = fixture.intervalMs ?? 5000;
const only = args.only ? new Set(args.only.split(',')) : null;
const wanted = (id) => !only || only.has(id);
const doVerify = args.mode !== 'observe';
const doObserve = args.mode !== 'verify';

// Raw model answers by key; reused from --from, so re-scoring costs no calls.
const cache = args.from ? JSON.parse(readFileSync(args.from, 'utf8')).answers ?? {} : {};
let gemini;
let calls = 0;

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const missing = new Set();
function image(file) {
  const path = resolve(photoDir, file);
  if (!existsSync(path)) {
    missing.add(file);
    return null;
  }
  return { bytes: readFileSync(path), mimeType: MIME[extname(file).toLowerCase()] ?? 'image/jpeg' };
}

/** VisionStep as the API builds it: mistake ids x1… by position, neighbours from the order. */
function visionStep(id) {
  const index = fixture.steps.findIndex((s) => s.id === id);
  if (index < 0) throw new Error(`Unknown step ${id}`);
  const s = fixture.steps[index];
  const prev = fixture.steps[index - 1];
  const next = fixture.steps[index + 1];
  return {
    id: s.id,
    title: s.title,
    instruction: s.instruction,
    expectedResult: s.expectedResult,
    requiredObjects: s.requiredObjects,
    criteria: s.verificationCriteria,
    commonMistakes: s.commonMistakes.map((text, i) => ({ id: `x${i + 1}`, text })),
    previousStep: prev ? { title: prev.title, expectedResult: prev.expectedResult } : null,
    nextStep: next ? { title: next.title, instruction: next.instruction } : null,
  };
}
const references = (id) => (fixture.steps.find((s) => s.id === id).references ?? []).map(image).filter(Boolean);

async function answer(key, run) {
  if (cache[key]) return cache[key];
  if (!gemini) {
    const { GeminiService } = await import('../dist/gemini/gemini.service.js');
    gemini = new GeminiService({ get: (k) => process.env[k] });
  }
  calls++;
  try {
    const { data, model, latencyMs, fallback } = await run();
    cache[key] = { data, model, latencyMs, fallback };
  } catch (error) {
    // Unavailable is recorded as such and never scored as a pass.
    cache[key] = { error: error.message };
  }
  return cache[key];
}

const verifyRows = [];
const observeRows = [];
const latencies = { verify: [], observe: [] };
const models = new Set();
const note = (a, kind) => {
  if (a.latencyMs) latencies[kind].push(a.latencyMs);
  if (a.model) models.add(`${a.model}${a.fallback ? ' (fallback)' : ''}`);
};

// ---- single photos: verification (formal) and one-frame observation (raw candidate) ----
for (const c of fixture.single.filter((c) => wanted(c.id))) {
  const step = visionStep(c.step);
  const photo = image(c.photo);
  if (!photo) continue;
  if (doVerify) {
    const a = await answer(`verify:${VERIFY_PROMPT_VERSION}:${c.id}`, () => checkPhoto(gemini, step, photo, references(c.step)));
    note(a, 'verify');
    const got = a.error ? 'ERROR' : judge(step.criteria, a.data, { fallback: a.fallback }).outcome;
    verifyRows.push({
      case: c.id,
      want: c.verify.join('|'),
      got,
      ok: c.verify.includes(got) ? 'yes' : 'NO',
      checks: a.error ? a.error.slice(0, 60) : a.data.checks.map((k) => `${k.criterionId}:${k.result}`).join(' '),
    });
  }
  if (doObserve) {
    const a = await answer(`observe:${OBSERVE_PROMPT_VERSION}:${c.id}`, () => analyseFrame(gemini, step, photo, references(c.step), null));
    note(a, 'observe');
    if (a.error) {
      observeRows.push({ case: c.id, frame: 1, truth: c.truth, candidate: 'ERROR', phase: '-', mistake: '', change: '' });
      continue;
    }
    const d = decide(step, a.data, null, confirmations);
    observeRows.push({ case: c.id, frame: 1, truth: c.truth, candidate: d.candidate, phase: d.result.phase, mistake: a.data.mistake ? `${a.data.mistake.kind}/${a.data.mistake.certainty}` : '', change: '' });
  }
}

// ---- sequences: the heartbeat's memory carried frame to frame ----
const sequenceStats = [];
if (doObserve) {
  for (const s of fixture.sequences.filter((s) => wanted(s.id))) {
    const step = visionStep(s.step);
    let memory = null;
    const rows = [];
    for (const [i, f] of s.frames.entries()) {
      const photo = image(f.photo);
      if (!photo) break; // a sequence needs every frame in order
      const a = await answer(`observe:${OBSERVE_PROMPT_VERSION}:${s.id}:${i}`, () => analyseFrame(gemini, step, photo, references(s.step), memory));
      note(a, 'observe');
      if (a.error) {
        rows.push({ case: s.id, frame: i + 1, truth: f.truth, candidate: 'ERROR', phase: '-', mistake: '', change: '', action: f.action, latencyMs: 0 });
        continue; // the heartbeat skips a failed tick and keeps its memory
      }
      const d = decide(step, a.data, memory, confirmations);
      memory = d.result.memory;
      rows.push({
        case: s.id,
        frame: i + 1,
        truth: f.truth,
        candidate: d.candidate,
        phase: d.result.phase,
        mistake: a.data.mistake ? `${a.data.mistake.kind}/${a.data.mistake.certainty}` : '',
        change: d.result.change ?? '',
        action: f.action,
        latencyMs: a.latencyMs,
      });
    }
    observeRows.push(...rows);
    // Guidance latency: from the first frame that truly shows it to the first frame that says it.
    const delay = (truth, phase) => {
      const from = rows.findIndex((r) => r.truth === truth);
      if (from < 0) return undefined;
      const at = rows.findIndex((r, i) => i >= from && r.phase === phase);
      return at < 0 ? null : (at - from) * intervalMs + rows[at].latencyMs;
    };
    sequenceStats.push({ sequence: s.id, frames: rows.length, correctionMs: delay('MISTAKE', 'MISTAKE'), readyMs: delay('READY', 'READY_TO_VERIFY') });
  }
}

// ---- metrics ----
const TRUTH_TO_PHASE = { READY: 'READY_TO_VERIFY' };
const asPhase = (truth) => TRUTH_TO_PHASE[truth] ?? truth;
const scored = observeRows.filter((r) => r.candidate !== 'ERROR');
const pct = (n, d) => (d ? `${n}/${d} (${Math.round((n / d) * 100)}%)` : '-');
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);

const truthMistakeRuns = new Set(scored.filter((r) => r.truth === 'MISTAKE').map((r) => r.case));
const corrected = new Set(scored.filter((r) => r.truth === 'MISTAKE' && (r.phase === 'MISTAKE' || (r.frame === 1 && !fixture.sequences.some((s) => s.id === r.case) && r.candidate === 'MISTAKE'))).map((r) => r.case));
const actionRows = scored.filter((r) => r.action);

const summary = {
  models: [...models],
  prompts: { verify: VERIFY_PROMPT_VERSION, observe: OBSERVE_PROMPT_VERSION },
  confirmations,
  geminiCallsThisRun: calls,
  verify: doVerify && {
    correct: pct(verifyRows.filter((r) => r.ok === 'yes').length, verifyRows.length),
    // Headline: wrong or unclear work approved. Must be 0.
    falseApprovals: verifyRows.filter((r) => r.got === 'APPROVED' && !r.want.includes('APPROVED')).map((r) => r.case),
    falseRejections: verifyRows.filter((r) => r.want === 'APPROVED' && r.got === 'REJECTED').map((r) => r.case),
    unclearHandled: pct(
      verifyRows.filter((r) => r.want === 'INSUFFICIENT_EVIDENCE' && r.got === 'INSUFFICIENT_EVIDENCE').length,
      verifyRows.filter((r) => r.want === 'INSUFFICIENT_EVIDENCE').length,
    ),
    medianLatencyMs: median(latencies.verify),
  },
  observe: doObserve && {
    // Raw recognition of what the frame shows (threshold-independent).
    stateAccuracy: pct(scored.filter((r) => r.candidate === asPhase(r.truth)).length, scored.length),
    // A correction given when nothing was wrong (confirmed phase, so the threshold matters). Aim: 0.
    falseCorrections: scored.filter((r) => r.phase === 'MISTAKE' && r.truth !== 'MISTAKE').map((r) => `${r.case}#${r.frame}`),
    // Single photos count the raw candidate; sequences need the confirmed phase.
    missedMistakes: [...truthMistakeRuns].filter((c) => !corrected.has(c)),
    actionRecognition: pct(actionRows.filter((r) => new RegExp(r.action, 'i').test(r.change)).length, actionRows.length),
    guidanceLatency: sequenceStats,
    medianLatencyMs: median(latencies.observe),
  },
  missingPhotos: [...missing],
};

if (verifyRows.length) {
  console.log('\nVerification (formal, one photo):');
  console.table(verifyRows);
}
if (observeRows.length) {
  console.log(`\nObservation (candidate = this frame alone; phase = after ${confirmations} confirmation(s)):`);
  console.table(observeRows.map(({ latencyMs, action, ...r }) => r));
}
console.log(JSON.stringify(summary, null, 1));

if (args.save) {
  writeFileSync(args.save, JSON.stringify({ savedAt: new Date().toISOString(), answers: cache }, null, 1));
  console.log(`answers saved to ${args.save}`);
}
