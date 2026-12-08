// EXPERIMENT: the baseline arm. Today's /observe path on the same clip and look times as the Live
// arms: Flash Lite, the /observe system prompt, one frame per look, the text memory chain from
// decide(). Writes the same JSONL as eval-live.mjs (arm "observe-gated") for score.py.
// Spends one request per look from the observe model's daily quota (Flash Lite: 500/day).
//
//   node --experimental-strip-types --no-warnings scripts/live-eval/eval-observe.mjs \
//     --frames <dir> --looks looks.json [--model gemini-3.5-flash-lite] [--out reports.jsonl] [--run 1]
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { perceptionModelSchema } from '@guidelens/shared';
import { OBSERVE_SYSTEM_INSTRUCTION, observeContextText } from '../../src/perception/prompts.ts';
import { decide } from '../../src/perception/decide.ts';
import { STEP as FINGER_STEP } from './step.mjs';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []),
);
// --step <file.json>: the step for a recorded real-object clip (same shape as step.mjs); default the finger test.
const STEP = args.step ? JSON.parse(fs.readFileSync(args.step, 'utf8')) : FINGER_STEP;
const MODEL = args.model ?? 'gemini-3.5-flash-lite';
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
const { $schema: _s, ...schema } = z.toJSONSchema(perceptionModelSchema, { target: 'draft-2020-12' });
const frames = fs.readdirSync(args.frames).filter((f) => f.endsWith('.jpg')).sort();
const at = (f) => Number(path.basename(f, '.jpg')) / 10;
const frameAt = (t) => frames.reduce((best, f) => (Math.abs(at(f) - t) < Math.abs(at(best) - t) ? f : best), frames[0]);
const looks = JSON.parse(fs.readFileSync(args.looks, 'utf8'));
const arm = `observe-gated:${MODEL}`;
const out = [];
let memory = null;
for (const look of looks) {
  let started = Date.now();
  try {
    let res;
    // The app's GeminiService retries once; 503 "high demand" spikes were seen on 2026-12-08, so retry more here.
    for (let attempt = 1; ; attempt++) {
      started = Date.now();
      try {
        res = await ai.models.generateContent({
      model: MODEL,
      contents: [{ role: 'user', parts: [
        { text: observeContextText(STEP, memory) },
        { text: 'Current camera frame (put boxes on this one):' },
        { inlineData: { mimeType: 'image/jpeg', data: fs.readFileSync(path.join(args.frames, frameAt(look.t))).toString('base64') } },
      ] }],
      config: { systemInstruction: OBSERVE_SYSTEM_INSTRUCTION, responseMimeType: 'application/json', responseJsonSchema: schema, temperature: 0 },
        });
        break;
      } catch (e) {
        if (attempt >= 4 || !/503|UNAVAILABLE|high demand/i.test(String(e.message))) throw e;
        await new Promise((r) => setTimeout(r, 4000 * attempt));
      }
    }
    const raw = perceptionModelSchema.parse(JSON.parse(res.text ?? ''));
    memory = decide(STEP, raw, memory, 2, look.moving).result.memory;
    out.push({ arm, run: args.run ?? '1', clipT: look.t, trigger: look.trigger, latencyMs: Date.now() - started, framesSent: 1, tokens: res.usageMetadata?.totalTokenCount ?? null, args: raw });
  } catch (e) {
    out.push({ arm, run: args.run ?? '1', clipT: look.t, missed: true, error: String(e.message ?? e).slice(0, 200) });
  }
}
fs.appendFileSync(args.out ?? 'reports-observe.jsonl', out.map((r) => JSON.stringify(r)).join('\n') + '\n');
const ok = out.filter((r) => !r.missed);
console.log(JSON.stringify({ arm, reports: ok.length, missed: out.length - ok.length, latencyMeanMs: Math.round(ok.reduce((a, r) => a + r.latencyMs, 0) / (ok.length || 1)), tokensPerLook: Math.round(ok.reduce((a, r) => a + (r.tokens ?? 0), 0) / (ok.length || 1)) }));
