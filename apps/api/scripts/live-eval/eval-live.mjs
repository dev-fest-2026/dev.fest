// EXPERIMENT (experiment/gemini-live-perception): replays a recorded clip into Gemini Live with the
// SAME system prompt, step context and report tool as the integrated observer, in one of several
// arms, and writes every report as JSONL for score.py. Frames come from a local folder (not committed).
//
//   node --experimental-strip-types --no-warnings scripts/live-eval/eval-live.mjs \
//     --frames <dir> --arm dense|sparse|gated|gated-stream|fresh [--every 3] [--looks looks.json]
//     [--model gemini-3.8-live] [--out reports.jsonl] [--run 1]
//     [--loops 7] [--compress 20000] [--remind]
//
// --loops N      play the clip N times in one session (long-session test); each report keeps its
//                clip time, and its run becomes "<run>.L<loop>" so score.py scores every loop
// --compress T   contextWindowCompression.triggerTokens = T (target T/2); default: the API default
// --remind       send the step text with every "Report now." (compression may drop the first one)
//
// dense         1 fps stream, "Report now." every --every s
// sparse        one frame + report every --every s, same session
// gated         one frame + report at each pixel-heartbeat look (gate_sim.py output)
// gated-stream  gated, plus a 1 fps stream between looks (NEXT_PUBLIC_LIVE_STREAM_MS=1000)
// fresh         like sparse, but a NEW session per report (no session memory: the control arm)
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { perceptionModelSchema } from '@guidelens/shared';
import { LIVE_SYSTEM_INSTRUCTION, observeContextText } from '../../src/perception/prompts.ts';
import { STEP as FINGER_STEP } from './step.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]?.startsWith('--') ? '' : all[i + 1]]] : a), []),
);
// --step <file.json>: the step for a recorded real-object clip (same shape as step.mjs); default the finger test.
// A file may also hold {"steps": [{"from": seconds, "step": {...}}, ...]} for a multi-step clip.
const STEP_FILE = args.step ? JSON.parse(fs.readFileSync(args.step, 'utf8')) : FINGER_STEP;
const STEPS = STEP_FILE.steps ?? [{ from: 0, step: STEP_FILE }];
// attempt = one session, new STEP text at a step change; step = a fresh session per step.
const SCOPE = args.scope ?? 'attempt';
const ARM = args.arm ?? 'sparse';
const EVERY = Number(args.every ?? 3);
const MODEL = args.model ?? 'gemini-3.8-live';
const RUN = args.run ?? '1';
// Wait between a report's frame and "Report now." (ms). 0 = same instant, as first built.
const SETTLE = Number(args.settle ?? 0);
// Reopen the session every ROTATE s, carrying the last report's state over as text (0 = never).
const ROTATE = Number(args.rotate ?? 0);
const LOOPS = Number(args.loops ?? 1);
const COMPRESS = Number(args.compress ?? 0);
const REMIND = 'remind' in args;
const ARM_NAME = [ARM, COMPRESS && `compress${COMPRESS}`, REMIND && 'remind', SETTLE && `settle${SETTLE}`, ROTATE && `rotate${ROTATE}`, args.scope && `scope-${SCOPE}`].filter(Boolean).join('+');
const key = (process.env.GEMINI_API_KEY ?? '').trim();
if (!args.frames || !key) throw new Error('need --frames and GEMINI_API_KEY');

let CONTEXT = `STEP ${observeContextText(STEPS[0].step, null)}`;
const { $schema: _s, ...parametersJsonSchema } = z.toJSONSchema(perceptionModelSchema);
const TOOL = { name: 'report_observation', description: 'Report what the camera shows now for the current step. Call it every time you are asked for a report.', parametersJsonSchema };

const frames = fs.readdirSync(args.frames).filter((f) => f.endsWith('.jpg')).sort();
const at = (f) => Number(path.basename(f, '.jpg')) / 10;
const frameAt = (t) => frames.reduce((best, f) => (Math.abs(at(f) - t) < Math.abs(at(best) - t) ? f : best), frames[0]);
const b64 = (f) => fs.readFileSync(path.join(args.frames, f)).toString('base64');
const end = at(frames.at(-1));

// Schedule of [time, kind] events: 'frame' sends a frame, 'report' sends frame + "Report now.".
let events = [];
if (ARM === 'dense') {
  for (const f of frames) if (Math.abs(at(f) - Math.round(at(f))) < 0.26) events.push([at(f), 'frame', f]);
  for (let t = EVERY; t <= end; t += EVERY) events.push([t, 'prompt', null]);
} else if (ARM === 'sparse' || ARM === 'fresh') {
  for (let t = EVERY; t <= end; t += EVERY) events.push([t, 'report', frameAt(t)]);
} else {
  const looks = JSON.parse(fs.readFileSync(args.looks, 'utf8'));
  for (const l of looks) events.push([l.t, 'report', frameAt(l.t), l.trigger]);
  if (ARM === 'gated-stream') for (let t = 1; t <= end; t += 1) if (!looks.some((l) => Math.abs(l.t - t) < 0.5)) events.push([t, 'frame', frameAt(t)]);
}
for (const st of STEPS.slice(1)) events.push([st.from, 'step', st]);
events.sort((a, b) => a[0] - b[0]);
// Loops: the same schedule again, shifted by the clip length (+1 s); [t, kind, f, trigger, loop, clipT].
const period = end + 1;
events = Array.from({ length: LOOPS }, (_, k) => events.map(([t, kind, f, trig]) => [t + k * period, kind, f, trig, k, t])).flat();

const URL_ = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${key}`;
const out = [];
const t0 = Date.now();

function open(carry = null) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL_);
    const s = { ws, pending: null, tokens: null, frames: 0, unprompted: 0 };
    ws.onopen = () =>
      ws.send(JSON.stringify({ setup: {
        model: `models/${MODEL}`,
        generationConfig: { responseModalities: ['AUDIO'], temperature: 0 },
        systemInstruction: { parts: [{ text: LIVE_SYSTEM_INSTRUCTION }] },
        tools: [{ functionDeclarations: [TOOL] }],
        contextWindowCompression: COMPRESS
          ? { triggerTokens: String(COMPRESS), slidingWindow: { targetTokens: String(Math.round(COMPRESS / 2)) } }
          : { slidingWindow: {} },
      } }));
    ws.onerror = () => reject(new Error('ws error'));
    ws.onmessage = async (m) => {
      const msg = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(await m.data.arrayBuffer()).toString());
      if (msg.setupComplete) {
        ws.send(JSON.stringify({ realtimeInput: { text: carry ? `${CONTEXT}
${carry}` : CONTEXT } }));
        resolve(s);
      }
      if (msg.usageMetadata?.totalTokenCount) s.tokens = msg.usageMetadata.totalTokenCount;
      for (const fc of msg.toolCall?.functionCalls ?? []) {
        ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ id: fc.id, name: fc.name, response: { ok: true } }] } }));
        if (!s.pending) { s.unprompted++; continue; }
        const p = s.pending;
        s.pending = null;
        out.push({ arm: ARM_NAME, run: p.run, wallT: p.wallT, stepId: [...STEPS].reverse().find((x) => x.from <= p.t).step.id, clipT: p.t, trigger: p.trigger ?? null, latencyMs: Date.now() - p.at, framesSent: s.frames, tokens: s.tokens, args: fc.args });
        s.frames = 0;
      }
    };
  });
}

const send = (s, obj) => s.ws.readyState === 1 && s.ws.send(JSON.stringify(obj));
const frame = (s, f) => { send(s, { realtimeInput: { video: { data: b64(f), mimeType: 'image/jpeg' } } }); s.frames++; };
let missed = 0;
let loopRun = RUN;
let wallNow = 0;
const prompt = (s, t, trigger) => {
  if (s.pending) { missed++; out.push({ arm: ARM_NAME, run: s.pending.run, wallT: s.pending.wallT, clipT: s.pending.t, missed: true }); }
  s.pending = { t, at: Date.now(), trigger, run: loopRun, wallT: wallNow };
  send(s, { realtimeInput: { text: REMIND ? `Report now.
${CONTEXT}` : 'Report now.' } });
};

let session = ARM === 'fresh' ? null : await open();
const startedAt = Date.now();
let openedAt = 0;
let rotations = 0;
/** What the last report said, as the API's step memory would carry it. */
const carryOver = () => {
  const last = out.filter((r) => !r.missed).at(-1);
  if (!last) return null;
  const crit = Object.fromEntries((last.args.criteria ?? []).map((c) => [c.criterionId, c.status]));
  return `PREVIOUS OBSERVATION (from an earlier session; verify it against the frames, do not copy it): ${JSON.stringify({ state: last.args.observedState, criteria: crit })}`;
};
for (const [tw, kind, f, trigger, loop, t] of events) {
  loopRun = LOOPS > 1 ? `${RUN}.L${loop}` : RUN;
  wallNow = tw;
  const wait = startedAt + tw * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (ROTATE && session && tw - openedAt >= ROTATE && !session.pending) {
    session.ws.close();
    session = await open(carryOver());
    openedAt = t;
    rotations++;
  }
  if (ARM === 'fresh' && kind === 'report') {
    const s = await open();
    frame(s, f);
    if (SETTLE) { await new Promise((r) => setTimeout(r, SETTLE)); frame(s, f); }
    prompt(s, t, trigger);
    await new Promise((r) => setTimeout(r, 5000));
    if (s.pending) { missed++; out.push({ arm: ARM_NAME, run: RUN, clipT: t, missed: true }); }
    s.ws.close();
    continue;
  }
  if (kind === 'step') {
    CONTEXT = `STEP ${observeContextText(f.step, null)}`;
    if (SCOPE === 'step' && session) {
      session.ws.close();
      session = await open();
      openedAt = t;
    } else if (session) send(session, { realtimeInput: { text: CONTEXT } });
    continue;
  }
  if (kind === 'frame') frame(session, f);
  if (kind === 'prompt') prompt(session, t, trigger);
  if (kind === 'report') {
    frame(session, f);
    if (SETTLE) { await new Promise((r) => setTimeout(r, SETTLE)); frame(session, f); }
    prompt(session, t, trigger);
  }
}
await new Promise((r) => setTimeout(r, 6000));
session?.ws.close();
const file = args.out ?? `reports-${ARM}-${RUN}.jsonl`;
fs.appendFileSync(file, out.map((r) => JSON.stringify(r)).join('\n') + '\n');
const ok = out.filter((r) => !r.missed);
console.log(JSON.stringify({ arm: ARM_NAME, run: RUN, reports: ok.length, missed, latencyMeanMs: Math.round(ok.reduce((a, r) => a + r.latencyMs, 0) / (ok.length || 1)), seconds: Math.round((Date.now() - t0) / 1000), unprompted: session?.unprompted ?? 0, rotations }));
process.exit(0);
