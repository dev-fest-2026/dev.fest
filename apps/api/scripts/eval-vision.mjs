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
// All selected media must be present. --from is an offline-only input.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    cases: { type: 'string' },
    from: { type: 'string' },
    save: { type: 'string' },
    report: { type: 'string' },
    mode: { type: 'string', default: 'both' },
    confirm: { type: 'string' },
    only: { type: 'string' },
  },
});
if (!args.cases || !['verify', 'observe', 'both'].includes(args.mode)) {
  console.error('Usage: --cases <cases.json> [--from <results.json>] [--save <results.json>] [--report <observations.json>] [--mode verify|observe|both] [--confirm N] [--only ids]');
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

// Keep provider provenance with the export. No credentials enter the artifact.
const offline = args.from !== undefined;
if (fixture.single.some((c) => c.arm === 'current' || c.arm === 'native')) {
  if (doVerify) throw new Error('Paired resolution cases require --mode observe.');
  if (!offline) {
    const limit = Number(process.env.GEMINI_CALL_BUDGET);
    const reserve = Number(process.env.GEMINI_VERIFY_RESERVE);
    if (!Number.isInteger(limit) || !Number.isInteger(reserve) || reserve < 8 || limit <= reserve) {
      throw new Error('Set an explicit GEMINI_CALL_BUDGET and reserve at least eight verification requests.');
    }
  }
}
const saved = offline ? JSON.parse(readFileSync(args.from, 'utf8')) : null;
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
if (offline && (!isRecord(saved) || saved.version !== 1 || !isRecord(saved.answers) || !isRecord(saved.modelConfig))) {
  throw new Error('Unsupported saved-answer export. Capture a fresh versioned export.');
}
const modelConfig = saved?.modelConfig ?? {
  verify: process.env.GEMINI_VERIFY_MODEL ?? null,
  observe: process.env.GEMINI_OBSERVE_MODEL ?? null,
};
for (const job of [...(doVerify ? ['verify'] : []), ...(doObserve ? ['observe'] : [])]) {
  const requested = process.env[`GEMINI_${job.toUpperCase()}_MODEL`];
  if (offline && requested !== undefined && requested !== modelConfig[job])
    throw new Error(`Saved ${job} model configuration does not match the requested configuration.`);
}
const cache = saved?.answers ?? Object.create(null);
let gemini;
let calls = 0;
let initialProviderUsage = 0;

const MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
function image(file) {
  const path = resolve(photoDir, file);
  if (!existsSync(path)) {
    throw new Error(`Missing selected media: ${file}`);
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
const references = (id) => (fixture.steps.find((s) => s.id === id).references ?? []).map(image);

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const mediaIdentity = ({ bytes, mimeType }) => [mimeType, sha256(bytes)];

async function answer(id, step, photo, refs, run) {
  const key = `${id}:${sha256(JSON.stringify([step, mediaIdentity(photo), refs.map(mediaIdentity)]))}`;
  if (Object.hasOwn(cache, key)) return cache[key];
  if (offline) throw new Error(`No matching saved answer for ${id}. Check the media, references and step context.`);
  if (!gemini) {
    const { GeminiService } = await import('../dist/gemini/gemini.service.js');
    gemini = new GeminiService({ get: (k) => process.env[k] });
    initialProviderUsage = gemini.usage().used;
  }
  calls++;
  try {
    const { data, model, latencyMs, fallback, tokens } = await run();
    cache[key] = { data, model, latencyMs, fallback, tokens };
  } catch (error) {
    // Unavailable is recorded as such and never scored as a pass.
    cache[key] = { error: error.message };
  }
  return cache[key];
}

const verifyRows = [];
const observeRows = [];
const observations = [];
const latencies = { verify: [], observe: [] };
const models = new Set();
const note = (a, kind) => {
  if (a.latencyMs) latencies[kind].push(a.latencyMs);
  if (a.model) models.add(`${a.model}${a.fallback ? ' (fallback)' : ''}`);
};

// Check all selected files before starting any provider work.
const singles = fixture.single.filter((c) => wanted(c.id));
const sequences = doObserve ? fixture.sequences.filter((s) => wanted(s.id)) : [];
const ids = [...singles, ...sequences].map((item) => item.id);
if (!ids.length) throw new Error('No selected evaluation cases.');
if (new Set(ids).size !== ids.length) throw new Error('Selected case IDs must be unique.');
for (const c of singles) {
  visionStep(c.step);
  image(c.photo);
  references(c.step);
}
for (const s of sequences) {
  visionStep(s.step);
  references(s.step);
  if (!s.frames.length) throw new Error(`No frames for sequence ${s.id}.`);
  for (const frame of s.frames) image(frame.photo);
}

// ---- single photos: verification (formal) and one-frame observation (raw candidate) ----
for (const c of singles) {
  const step = visionStep(c.step);
  const photo = image(c.photo);
  const refs = references(c.step);
  if (doVerify) {
    const a = await answer(`verify:${VERIFY_PROMPT_VERSION}:${c.id}`, step, photo, refs, () => checkPhoto(gemini, step, photo, refs));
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
    const a = await answer(`observe:${OBSERVE_PROMPT_VERSION}:single:${c.id}`, step, photo, refs, () => analyseFrame(gemini, step, photo, refs, null));
    note(a, 'observe');
    if (args.report) observations.push({ id: c.id, pairId: c.pairId, arm: c.arm, pts: c.pts, resolutionChanged: c.resolutionChanged, ...a });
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
  for (const s of sequences) {
    const step = visionStep(s.step);
    const refs = references(s.step);
    let memory = null;
    const rows = [];
    for (const [i, f] of s.frames.entries()) {
      const photo = image(f.photo);
      const a = await answer(`observe:${OBSERVE_PROMPT_VERSION}:sequence:${s.id}:${i}`, step, photo, refs, () => analyseFrame(gemini, step, photo, refs, memory));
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
  geminiCallsThisRun: calls, // evaluator jobs, retained for existing exports
  providerRequestsThisRun: gemini ? gemini.usage().used - initialProviderUsage : 0,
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
  availability: {
    verify: { planned: verifyRows.length, answered: verifyRows.filter((r) => r.got !== 'ERROR').length, providerErrors: verifyRows.filter((r) => r.got === 'ERROR').length },
    observe: { planned: observeRows.length, answered: scored.length, providerErrors: observeRows.length - scored.length },
  },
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

if (args.report) {
  writeFileSync(args.report, JSON.stringify({ summary, observations }, null, 2));
}

if (args.save) {
  writeFileSync(args.save, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), modelConfig, answers: cache }, null, 1));
  console.log(`answers saved to ${args.save}`);
}
