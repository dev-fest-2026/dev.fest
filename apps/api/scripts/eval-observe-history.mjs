// Single-frame vs multi-frame observation (docs/visual-perception/HEARTBEAT-EVIDENCE.md).
// Input: the looks a replayed clip produces through the real heartbeat
// (apps/web/scripts/replay-heartbeat.replay.ts, REPLAY_OUT): each look's frame plus the evidence
// keyframes taken since the previous look, and the clip's action marks.
// Arm A = current frame only; arm B = current frame + earlier frames (previousFrames). Same looks,
// prompt, model, temperature 0 and real decide(), with each arm's own memory carried look to look.
//
//   npx nest build, then (key from the env file, never printed):
//     node --env-file=<api .env.development.local> scripts/eval-observe-history.mjs \
//       --looks clip2.looks.json --save observe-history-clip2.json [--delay 4500] \n//       [--truth ../../docs/visual-perception/clip2-step2-truth.json]
//   Re-score without calls: --from observe-history-clip2.json
//
// Pacing: --delay ms between calls (Flash: 5/min). A 429/503 is retried with back-off; an answer
// that still fails is recorded as unavailable and never scored.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    looks: { type: 'string' },
    from: { type: 'string' },
    save: { type: 'string' },
    step: { type: 'string', default: 'step-2' },
    cases: { type: 'string', default: '../../docs/visual-perception/finger-cases.json' },
    delay: { type: 'string', default: '0' },
    retries: { type: 'string', default: '3' },
    truth: { type: 'string' },
    // Names the evidence variant of the looks file, so arm B answers of two buffer policies are kept apart.
    tag: { type: 'string', default: '' },
    arms: { type: 'string', default: 'A,B' },
    // Repeat index: a new value asks again (run-to-run variance at temperature 0).
    rep: { type: 'string', default: '' },
  },
});
if (!args.looks) {
  console.error('Usage: --looks <looks.json> [--from <results.json>] [--save <results.json>] [--delay ms]');
  process.exit(2);
}

const { decide } = await import('../dist/perception/decide.js');
const { analyseFrame } = await import('../dist/perception/analyse.js');
const { OBSERVE_PROMPT_VERSION } = await import('../dist/perception/prompts.js');

const exp = JSON.parse(readFileSync(args.looks, 'utf8'));
const fixture = JSON.parse(readFileSync(args.cases, 'utf8'));
const truth = args.truth ? JSON.parse(readFileSync(args.truth, 'utf8')).states : [];
const truthAt = (t) => truth.find((s) => t >= s.from && t <= s.to)?.phase ?? null;
const cache = args.from ? (JSON.parse(readFileSync(args.from, 'utf8')).answers ?? {}) : {};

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
const jpeg = (b64) => ({ bytes: Buffer.from(b64, 'base64'), mimeType: 'image/jpeg' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let gemini;
let calls = 0;
async function ask(key, look, memory, withHistory) {
  if (cache[key] && !cache[key].error) return cache[key]; // failed answers are asked again
  if (!gemini) {
    const { GeminiService } = await import('../dist/gemini/gemini.service.js');
    gemini = new GeminiService({ get: (k) => process.env[k] });
  }
  const earlier = withHistory ? look.previous.map((p) => ({ image: jpeg(p.jpeg), secondsAgo: p.secondsAgo })) : [];
  for (let attempt = 0; ; attempt++) {
    if (calls > 0) await sleep(Number(args.delay));
    calls++;
    try {
      const { data, model, latencyMs, fallback, tokens } = await analyseFrame(gemini, step, jpeg(look.jpeg), [], memory, earlier);
      return (cache[key] = { data, model, latencyMs, fallback, tokens });
    } catch (error) {
      const msg = String(error?.message ?? error);
      const busy = /429|RESOURCE_EXHAUSTED|503|UNAVAILABLE|overloaded|rate/i.test(msg);
      if (busy && attempt < Number(args.retries)) {
        const wait = 15_000 * 2 ** attempt;
        console.error(`busy (${msg.slice(0, 80)}); retry in ${wait / 1000} s`);
        await sleep(wait);
        continue;
      }
      return (cache[key] = { error: msg.slice(0, 200) });
    }
  }
}

// An action "ended since the previous look" if a mark's end falls in (previous look, this look].
const ended = (i) => exp.marks.filter((m) => m.end > (i ? exp.looks[i - 1].at : -1) && m.end <= exp.looks[i].at);
const during = (t) => exp.marks.some((m) => t >= m.start && t <= m.end);

const clipName = String(exp.clip ?? args.looks).split(/[\\/]/).pop().replace(/^frames-|\.json$/g, '');
const arms = Object.fromEntries(args.arms.split(',').map((a) => [a, { history: a !== 'A' }]));
const rows = [];
for (const [arm, { history }] of Object.entries(arms)) {
  let memory = null;
  for (const [i, look] of exp.looks.entries()) {
    const key = `${OBSERVE_PROMPT_VERSION}:${clipName}:${args.step}:${arm}${history && args.tag ? `:${args.tag}` : ''}:${look.at}:${look.frame}${args.rep ? `:rep${args.rep}` : ''}`;
    const a = await ask(key, look, memory, history);
    const row = { arm, look: i + 1, at: look.at, trigger: look.trigger, earlier: history ? look.previous.length : 0, actionEnded: ended(i).length > 0, midAction: during(look.at), truth: truthAt(look.at) };
    if (a.error) {
      rows.push({ ...row, candidate: 'ERROR', change: a.error.slice(0, 40) });
      continue; // the heartbeat keeps its memory after a failed look
    }
    const d = decide(step, a.data, memory, undefined, look.moving);
    memory = d.result.memory;
    rows.push({ ...row, candidate: d.candidate, change: d.result.change ?? '', latencyMs: a.latencyMs, model: a.model, promptTokens: a.tokens?.prompt });
  }
}

const pct = (n, d) => (d ? `${n}/${d} (${Math.round((n / d) * 100)}%)` : '-');
const median = (xs) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);
const summary = Object.fromEntries(
  Object.keys(arms).map((arm) => {
    const r = rows.filter((x) => x.arm === arm);
    const ok = r.filter((x) => x.candidate !== 'ERROR');
    const withAction = ok.filter((x) => x.actionEnded);
    const idle = ok.filter((x) => !x.actionEnded && !x.midAction && x.look > 1);
    const judged = ok.filter((x) => x.truth);
    return [arm, {
      answered: pct(ok.length, r.length),
      actionsNamed: pct(withAction.filter((x) => x.change).length, withAction.length),
      changesWithNoAction: pct(idle.filter((x) => x.change).length, idle.length),
      stateAccuracy: pct(judged.filter((x) => x.candidate === x.truth).length, judged.length),
      mistakeCandidates: ok.filter((x) => x.candidate === 'MISTAKE').length,
      falseMistakes: judged.filter((x) => x.candidate === 'MISTAKE' && x.truth !== 'MISTAKE').length,
      missedMistakes: judged.filter((x) => x.truth === 'MISTAKE' && x.candidate !== 'MISTAKE').length,
      uncertain: ok.filter((x) => x.candidate === 'UNCERTAIN').length,
      medianLatencyMs: median(ok.map((x) => x.latencyMs)),
      medianPromptTokens: median(ok.map((x) => x.promptTokens).filter((x) => x != null)),
      earlierFramesSent: ok.reduce((n, x) => n + x.earlier, 0),
      models: [...new Set(ok.map((x) => x.model))],
    }];
  }),
);

console.table(rows.map(({ latencyMs, model, promptTokens, ...r }) => r));
console.log(JSON.stringify({ prompt: OBSERVE_PROMPT_VERSION, clip: clipName, tag: args.tag, step: args.step, replay: exp.summary, callsThisRun: calls, summary }, null, 1));
if (args.save) {
  writeFileSync(args.save, JSON.stringify({ savedAt: new Date().toISOString(), answers: cache }, null, 1));
  console.log(`answers saved to ${args.save}`);
}
