// Run with Node. All paths refer to private local evaluation files.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [exportFile, labelFile, outDir] = process.argv.slice(2);
if (!exportFile || !labelFile || !outDir) {
  throw new Error('Usage: node prepare-vision-pairs.mjs <clip.pairs.json> <labels.json> <new-output-directory>');
}
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const exported = read(exportFile);
const labels = read(labelFile);
if (exported.version !== 1 || exported.jpegQuality !== 0.75 ||
    !/^[a-f0-9]{64}$/.test(exported.source?.sha256 ?? '') ||
    !Array.isArray(exported.frames) || exported.frames.length === 0) {
  throw new Error('Invalid or empty frame export.');
}
if (!Array.isArray(labels.steps) || !labels.steps.length || !Array.isArray(labels.single) || !labels.single.length ||
    labels.steps.some((step) => step.references?.length)) {
  throw new Error('Provide labeled steps and cases. This current-frame comparison does not accept reference images.');
}

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
function decodeJpeg(image) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof image?.jpeg !== 'string' || !image.jpeg.startsWith(prefix)) throw new Error('Expected JPEG.');
  const bytes = Buffer.from(image.jpeg.slice(prefix.length), 'base64');
  if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) {
    throw new Error('Invalid JPEG markers.');
  }
  return bytes;
}
const frames = new Map();
let previous = -Infinity;
for (const frame of exported.frames) {
  if (!/^frame-\d{4}$/.test(frame.id) || frames.has(frame.id) ||
      !Number.isFinite(frame.pts) || frame.pts < 0 || frame.pts <= previous ||
      !Number.isFinite(frame.requestedAt) || frame.requestedAt < 0 || frame.pts < frame.requestedAt) {
    throw new Error('Frames need unique IDs and strictly increasing presented timestamps.');
  }
  previous = frame.pts;
  const { width, height } = frame.native ?? {};
  if (![width, height].every((dimension) => Number.isInteger(dimension) && dimension > 0)) {
    throw new Error('Invalid native dimensions.');
  }
  const scale = Math.min(1, 640 / width);
  if (frame.current?.width !== Math.round(width * scale) ||
      frame.current?.height !== Math.round(height * scale)) {
    throw new Error('Current arm does not match the 640 px no-upscale rule.');
  }
  frames.set(frame.id, frame);
}
const caseIds = new Set();
const stepIds = new Set(labels.steps.map((step) => step.id));
const photos = new Map();
const pairs = [];
const single = [];
for (const [index, { id, step, frame: frameId, truth, ...annotation }] of labels.single.entries()) {
  if (typeof id !== 'string' || !/^[\w.-]+$/.test(id) || caseIds.has(id) ||
      !frames.has(frameId) || !stepIds.has(step) || typeof truth !== 'string' || !truth.trim()) {
    throw new Error('Each labeled case needs a unique ID, known frame and step, and an observation truth label.');
  }
  caseIds.add(id);
  const frame = frames.get(frameId);
  const resolutionChanged = frame.native.width > 640;
  const source = { clipSha256: exported.source.sha256, frameId, pts: frame.pts, requestedAt: frame.requestedAt };
  const order = index % 2 === 0 ? ['current', 'native'] : ['native', 'current'];
  const variants = {};
  for (const arm of order) {
    const photo = frameId + '-' + arm + '.jpg';
    const image = frame[arm];
    const bytes = photos.get(photo) ?? decodeJpeg(image);
    photos.set(photo, bytes);
    variants[arm] = { photo, width: image.width, height: image.height, bytes: bytes.length, sha256: sha256(bytes) };
    single.push({ id: id + '.' + arm, step, truth, photo, pairId: id, arm, pts: frame.pts, resolutionChanged });
  }
  pairs.push({ id, group: labels.group ?? null, step, truth, ...source, resolutionChanged, annotation, ...variants });
}
// Validate the entire selection before creating any files. Existing outputs require a new path.
mkdirSync(outDir);
for (const [name, bytes] of photos) writeFileSync(join(outDir, name), bytes);
writeFileSync(join(outDir, 'cases.json'), JSON.stringify({ photos: '.', steps: labels.steps, single, sequences: [] }, null, 2));
writeFileSync(join(outDir, 'pairs.json'), JSON.stringify({ source: exported.source, jpegQuality: exported.jpegQuality, browser: exported.browser, pairs }, null, 2));
console.log(JSON.stringify({ pairs: pairs.length, orderedCases: single.length, output: outDir }));
