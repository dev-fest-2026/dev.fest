// EXPERIMENT (experiment/spatial-guidance, Phase 1): can Gemini locate named parts in a frame
// precisely enough to anchor guidance graphics? Asks Flash Lite (generateContent) and Gemini Live
// (one fresh session per frame, function call) for a point and a box per part, and writes JSONL
// for spatial-draw.py. Frames are local and never committed.
//
//   node --experimental-strip-types --no-warnings scripts/live-eval/spatial-probe.mjs \
//     --cases cases.json --out spatial.jsonl [--models flash-lite,live] [--runs 1]
//
// cases.json: [{ "frame": "<path>.jpg", "parts": ["thumb", "index finger", ...], "context": "..." }]
import fs from 'node:fs';
import { GoogleGenAI, Type } from '@google/genai';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []),
);
const key = (process.env.GEMINI_API_KEY ?? '').trim();
if (!args.cases || !key) throw new Error('need --cases and GEMINI_API_KEY');
const cases = JSON.parse(fs.readFileSync(args.cases, 'utf8'));
const models = (args.models ?? 'flash-lite,live').split(',');
const runs = Number(args.runs ?? 1);
const out = args.out ?? 'spatial.jsonl';

const PROMPT = (c) => `${c.context ?? ''}
Locate each of these parts in the image: ${c.parts.join(', ')}.
For each part give:
- state: its visible state in a few words (for a finger: "raised" or "folded"), or "not visible";
- point: [y, x] on a 0-1000 grid of the image, on the part itself (for a finger: its tip if raised, its middle knuckle if folded);
- box2d: [ymin, xmin, ymax, xmax] on the same 0-1000 grid, tight around the part.
Use null for point and box2d if the part is not visible. The image is not mirrored: use the person's anatomy, not the image side, to name fingers.`;

const partSchema = {
  type: Type.OBJECT,
  properties: {
    label: { type: Type.STRING },
    state: { type: Type.STRING },
    point: { type: Type.ARRAY, items: { type: Type.NUMBER }, nullable: true },
    box2d: { type: Type.ARRAY, items: { type: Type.NUMBER }, nullable: true },
  },
  required: ['label', 'state', 'point', 'box2d'],
};
const responseSchema = { type: Type.OBJECT, properties: { parts: { type: Type.ARRAY, items: partSchema } }, required: ['parts'] };
const jsonSchema = {
  type: 'object',
  properties: {
    parts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          label: { type: 'string' },
          state: { type: 'string' },
          point: { type: ['array', 'null'], items: { type: 'number' } },
          box2d: { type: ['array', 'null'], items: { type: 'number' } },
        },
        required: ['label', 'state', 'point', 'box2d'],
      },
    },
  },
  required: ['parts'],
};

const ai = new GoogleGenAI({ apiKey: key });
async function flashLite(c, b64) {
  const t = Date.now();
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const r = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: b64 } }, { text: PROMPT(c) }] }],
        config: { responseMimeType: 'application/json', responseSchema, temperature: 0 },
      });
      return { ms: Date.now() - t, tokens: r.usageMetadata?.totalTokenCount ?? null, ...JSON.parse(r.text) };
    } catch (e) {
      if (attempt === 3) throw e;
      await new Promise((res) => setTimeout(res, 3000 * (attempt + 1)));
    }
  }
}

const LIVE_URL = `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent?key=${key}`;
function live(c, b64) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(LIVE_URL);
    let asked = 0;
    const timer = setTimeout(() => (ws.close(), reject(new Error('live timeout'))), 20000);
    ws.onopen = () =>
      ws.send(JSON.stringify({ setup: {
        model: 'models/gemini-3.8-live',
        generationConfig: { responseModalities: ['AUDIO'], temperature: 0 },
        systemInstruction: { parts: [{ text: 'You watch a camera for a task-guidance app. Answer only by calling report_parts.' }] },
        tools: [{ functionDeclarations: [{ name: 'report_parts', description: 'Report the location of the requested parts in the current frame.', parametersJsonSchema: jsonSchema }] }],
      } }));
    ws.onerror = () => reject(new Error('ws error'));
    ws.onmessage = async (m) => {
      const msg = JSON.parse(typeof m.data === 'string' ? m.data : Buffer.from(await m.data.arrayBuffer()).toString());
      if (msg.setupComplete) {
        // A lone frame is often not seen (EXPERIMENT-GEMINI-LIVE.md): the frame three times over ~2 s.
        for (let i = 0; i < 3; i++) {
          ws.send(JSON.stringify({ realtimeInput: { video: { data: b64, mimeType: 'image/jpeg' } } }));
          await new Promise((res) => setTimeout(res, 700));
        }
        asked = Date.now();
        ws.send(JSON.stringify({ realtimeInput: { text: PROMPT(c) } }));
      }
      for (const fc of msg.toolCall?.functionCalls ?? []) {
        if (!asked) continue;
        clearTimeout(timer);
        ws.close();
        resolve({ ms: Date.now() - asked, tokens: null, ...fc.args });
      }
    };
  });
}

for (let run = 1; run <= runs; run++)
  for (const c of cases) {
    const b64 = fs.readFileSync(c.frame).toString('base64');
    for (const model of models) {
      let r;
      try {
        r = model === 'live' ? await live(c, b64) : await flashLite(c, b64);
      } catch (e) {
        r = { error: e.message };
      }
      fs.appendFileSync(out, JSON.stringify({ run, model, frame: c.frame, asked: c.parts, ...r }) + '\n');
      console.log(run, model, c.frame.split('/').slice(-2).join('/'), r.error ?? `${r.ms} ms, ${r.parts?.length} parts`);
    }
  }
