// Experiment (NEXT_PUBLIC_PERCEPTION_SIGNALS=hands only): puts the MediaPipe wasm and the hand model
// under public/mediapipe/, so nothing is loaded from a CDN at runtime. The files are git-ignored.
// The wasm is copied from node_modules; the model is downloaded once (7.8 MB) if it is missing.
import { copyFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const MODEL_BYTES = 7_819_105;

const web = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(web, 'public', 'mediapipe');
const pkg = dirname(createRequire(join(web, 'package.json')).resolve('@mediapipe/tasks-vision'));

mkdirSync(join(out, 'wasm'), { recursive: true });
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'])
  copyFileSync(join(pkg, 'wasm', file), join(out, 'wasm', file));
console.log('wasm copied to public/mediapipe/wasm');

const model = join(out, 'hand_landmarker.task');
if (existsSync(model) && statSync(model).size === MODEL_BYTES) {
  console.log('model already present');
} else {
  const res = await fetch(MODEL_URL);
  if (!res.ok) throw new Error(`model download failed: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.length !== MODEL_BYTES) throw new Error(`unexpected model size ${bytes.length}`);
  writeFileSync(model, bytes);
  console.log(`model saved (${bytes.length} bytes)`);
}
