// Optional offline tool. No network calls and no production application dependencies.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { decideReferenceCrop, registerReference } from './reference-roi.mjs';

const { values: args } = parseArgs({
  options: {
    reference: { type: 'string' },
    query: { type: 'string' },
    annotations: { type: 'string' },
    target: { type: 'string' },
    opencv: { type: 'string' },
    sharp: { type: 'string' },
    output: { type: 'string' },
  },
});
if (
  [
    'reference',
    'query',
    'annotations',
    'target',
    'opencv',
    'sharp',
    'output',
  ].some((name) => !args[name])
) {
  throw Error(
    'Usage: node propose-reference-roi.mjs --reference <PNG> --query <oriented PNG/JPEG> --annotations <JSON> --target <name> --opencv <opencv.js> --sharp <installed module path> --output <new JPEG>',
  );
}
const start = performance.now();
const load = createRequire(import.meta.url);
const sharp = load(resolve(args.sharp));
const opencv = load(resolve(args.opencv));
const cv = opencv.Mat
  ? opencv
  : (await new Promise((res) => opencv.then((value) => res({ value })))).value;
const annotate = JSON.parse(readFileSync(args.annotations, 'utf8'));
const box = annotate.footprints?.[args.target];
const normalized = (values) =>
  values.every((n) => Number.isFinite(n) && n >= 0 && n <= 1000);
if (
  !Array.isArray(box) ||
  box.length !== 4 ||
  !normalized(box) ||
  box[0] >= box[2] ||
  box[1] >= box[3] ||
  !Array.isArray(annotate.board) ||
  annotate.board.length !== 4 ||
  annotate.board.some(
    (p) => !Array.isArray(p) || p.length !== 2 || !normalized(p),
  )
)
  throw Error('Invalid board polygon or target annotation');
const refBytes = readFileSync(args.reference);
if (
  annotate.decodedSha256 &&
  createHash('sha256').update(refBytes).digest('hex') !== annotate.decodedSha256
)
  throw Error('Reference image does not match its annotation hash');
async function preprocess(input) {
  const meta = await sharp(input).metadata();
  if (meta.orientation && meta.orientation !== 1)
    throw Error(
      'Normalize image orientation before annotating or registering.',
    );
  const { data, info } = await sharp(input)
    .resize({ width: 800, withoutEnlargement: true })
    .grayscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    pixels: data,
    width: info.width,
    height: info.height,
    nativeWidth: meta.width,
    nativeHeight: meta.height,
  };
}
const bytes = readFileSync(args.query);
const [reference, query] = await Promise.all([
  preprocess(refBytes),
  preprocess(bytes),
]);
const registration = registerReference(cv, reference, query, annotate);
const result = registration.reason
  ? {
      crop: null,
      reason: registration.reason,
      matches: registration.matches.length,
    }
  : decideReferenceCrop({
      reference,
      query,
      ...registration,
      board: annotate.board,
      box,
      target: args.target,
    });
if (result.crop)
  writeFileSync(
    args.output,
    await sharp(bytes).extract(result.crop).jpeg({ quality: 75 }).toBuffer(),
    { flag: 'wx' },
  );
console.log(
  JSON.stringify({ ...result, ms: Math.round(performance.now() - start) }),
);
