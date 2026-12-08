// Experiment (experiment/gemini-live-perception): streams recorded clip frames into one Gemini Live
// session and logs the structured reports (function calls), latency and token usage.
// Frames are read from a local folder (never committed). Raw WebSocket, no extra dependency.
//
//   node scripts/probe-live.mjs --frames <dir> [--fps 1] [--every 3] [--model gemini-3.8-live]
//        [--modality AUDIO|TEXT] [--task "<step text>"] [--out result.json] [--limit 0]
//        [--cut 30]   (close + resume the session after N s, to test recovery)
//
// Frame file names are tenths of a second (00125.jpg = 12.5 s), as written by the extractor.
import fs from 'node:fs';
import path from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []),
);
const FRAMES = args.frames;
const FPS = Number(args.fps ?? 1);
const EVERY = Number(args.every ?? 3); // seconds of clip between "report now" prompts
const MODEL = args.model ?? 'gemini-3.8-live';
const MODALITY = args.modality ?? 'AUDIO';
const LIMIT = Number(args.limit ?? 0);
const CUT = Number(args.cut ?? 0);
const TASK =
  args.task ??
  'Finger-raising test. Starting from a closed fist, the person raises fingers one at a time: thumb, index, middle, ring, little.';
const key = (process.env.GEMINI_API_KEY ??
  fs.readFileSync(new URL('../.env.development.local', import.meta.url), 'utf8').match(/^GEMINI_API_KEY=(.*)$/m)?.[1] ?? '')
  .trim()
  .replace(/^"|"$/g, '');
if (!FRAMES || !key) throw new Error('need --frames and GEMINI_API_KEY');

export const REPORT_TOOL = {
  name: 'report_observation',
  description: 'Report what the camera shows now. Call it every time you are asked for a report.',
  parameters: {
    type: 'OBJECT',
    properties: {
      observedState: { type: 'STRING', description: 'Current visible state of the task, one sentence.' },
      action: { type: 'STRING', description: 'Action performed since the last report, or "none".' },
      actionStatus: { type: 'STRING', enum: ['NONE', 'STARTED', 'ONGOING', 'FINISHED'] },
      cameraMoved: { type: 'BOOLEAN', description: 'Only the camera viewpoint changed since the last report.' },
      objectMoved: { type: 'BOOLEAN', description: 'An object or hand in the scene really moved.' },
      objects: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            label: { type: 'STRING' },
            box2d: { type: 'ARRAY', items: { type: 'INTEGER' }, description: '[ymin,xmin,ymax,xmax] 0-1000' },
          },
          required: ['label'],
        },
      },
      visibility: { type: 'STRING', enum: ['GOOD', 'PARTIAL', 'POOR'] },
      confidence: { type: 'STRING', enum: ['HIGH', 'LOW'], description: 'LOW when the evidence is insufficient.' },
    },
    required: ['observedState', 'action', 'actionStatus', 'cameraMoved', 'objectMoved', 'visibility', 'confidence'],
  },
};

let TOOL = REPORT_TOOL;
if (args.contract) {
  const { z } = await import('zod');
  const { perceptionModelSchema } = await import('../../../packages/shared/dist/index.js');
  const { $schema, ...parametersJsonSchema } = z.toJSONSchema(perceptionModelSchema);
  TOOL = { name: 'report_observation', description: REPORT_TOOL.description, parametersJsonSchema };
}
const SYSTEM = `You watch a live camera stream of a person doing a physical task and report what you see.
Task: ${TASK}
You never approve steps or talk to the person. You answer ONLY by calling report_observation.
Use the whole stream since the last report, not just the newest frame: name an action only if you saw it happen across frames.
A camera pan or shake is not an action (cameraMoved=true, objectMoved=false).
If you cannot see well enough, set confidence LOW instead of guessing.`;

const frames = fs.readdirSync(FRAMES).filter((f) => f.endsWith('.jpg')).sort();
const at = (f) => Number(path.basename(f, '.jpg')) / 10;
const step = 1 / FPS;
const picked = [];
for (let t = 0, i = 0; i < frames.length; i++) if (at(frames[i]) + 1e-6 >= t) { picked.push(frames[i]); t += step; }
const sent = LIMIT ? picked.slice(0, LIMIT) : picked;

const URL_ = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${key}`;
const log = { model: MODEL, fps: FPS, every: EVERY, modality: MODALITY, frames: sent.length, reports: [], events: [], usage: [] };
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
let handle = null; // session resumption handle

function open(resume) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL_);
    ws.onopen = () =>
      ws.send(JSON.stringify({
        setup: {
          model: `models/${MODEL}`,
          generationConfig: { responseModalities: [MODALITY], temperature: 0 },
          systemInstruction: { parts: [{ text: SYSTEM }] },
          tools: [{ functionDeclarations: [TOOL] }],
          contextWindowCompression: { slidingWindow: {} },
          sessionResumption: resume && handle ? { handle } : {},
          ...(MODALITY === 'AUDIO' ? { outputAudioTranscription: {} } : {}),
        },
      }));
    ws.onerror = (e) => reject(new Error('ws error ' + (e.message ?? '')));
    ws.onclose = (e) => { log.events.push({ t: now(), close: e.code, reason: e.reason }); };
    ws.onmessage = async (m) => {
      const msg = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(await m.data.arrayBuffer()).toString());
      if (msg.setupComplete) return resolve(ws);
      if (msg.sessionResumptionUpdate?.newHandle) handle = msg.sessionResumptionUpdate.newHandle;
      if (msg.usageMetadata) log.usage.push({ t: now(), ...msg.usageMetadata });
      if (msg.goAway) log.events.push({ t: now(), goAway: msg.goAway });
      if (msg.toolCall) {
        for (const fc of msg.toolCall.functionCalls ?? []) {
          log.reports.push({ t: now(), clipT: pending?.clipT ?? null, latency: pending ? now() - pending.at : null, args: fc.args });
          ws.send(JSON.stringify({ toolResponse: { functionResponses: [{ id: fc.id, name: fc.name, response: { ok: true } }] } }));
        }
        pending = null;
      }
      const text = msg.serverContent?.outputTranscription?.text ?? msg.serverContent?.modelTurn?.parts?.map((p) => p.text).filter(Boolean).join('');
      if (text) log.events.push({ t: now(), text });
      if (msg.error) log.events.push({ t: now(), error: msg.error });
    };
  });
}

let pending = null;
let ws = await open(false);
log.events.push({ t: now(), setup: 'ok' });
const start = Date.now();
let lastPrompt = 0;
let cut = false;
for (const f of sent) {
  const clipT = at(f);
  // real-time pacing: frame k goes out at clipT seconds after start
  const wait = start + clipT * 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (CUT && !cut && clipT >= CUT) {
    cut = true;
    ws.close();
    const t = now();
    ws = await open(true);
    log.events.push({ t: now(), resumed: !!handle, reconnectS: now() - t });
  }
  if (ws.readyState !== 1) break;
  ws.send(JSON.stringify({ realtimeInput: { video: { data: fs.readFileSync(path.join(FRAMES, f)).toString('base64'), mimeType: 'image/jpeg' } } }));
  if (clipT - lastPrompt >= EVERY) {
    lastPrompt = clipT;
    if (pending) log.events.push({ t: now(), missed: pending.clipT });
    pending = { clipT, at: now() };
    ws.send(JSON.stringify({ realtimeInput: { text: 'Report now.' } }));
  }
}
await new Promise((r) => setTimeout(r, 8000));
ws.close();
const answered = log.reports.length;
const lat = log.reports.map((r) => r.latency).filter((x) => x != null);
const last = log.usage.at(-1) ?? {};
log.summary = {
  prompts: Math.floor((at(sent.at(-1)) ?? 0) / EVERY),
  reports: answered,
  latencyMeanS: lat.length ? +(lat.reduce((a, b) => a + b, 0) / lat.length).toFixed(2) : null,
  latencyMaxS: lat.length ? +Math.max(...lat).toFixed(2) : null,
  totalTokens: last.totalTokenCount ?? null,
  promptTokens: last.promptTokenCount ?? null,
  bytesSent: sent.reduce((s, f) => s + fs.statSync(path.join(FRAMES, f)).size, 0),
};
if (args.out) fs.writeFileSync(args.out, JSON.stringify(log, null, 1));
console.log(JSON.stringify(log.summary));
if (args.contract) for (const r of log.reports) console.log(r.clipT, JSON.stringify(r.args).slice(0, 400));
else for (const r of log.reports) console.log(`${r.clipT}s +${r.latency?.toFixed(1)}s ${r.args.actionStatus} | ${r.args.action} | cam=${r.args.cameraMoved} obj=${r.args.objectMoved} ${r.args.confidence} | ${r.args.observedState}`);
for (const e of log.events.filter((e) => !e.text)) console.log(JSON.stringify(e));
