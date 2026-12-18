import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('prepares identical-timestamp paired inputs and an offline measurement report', () => {
  const root = mkdtempSync(join(tmpdir(), 'guidelens-pairs-'));
  try {
    const write = (name, data) => writeFileSync(join(root, name), JSON.stringify(data));
    const read = (name) => JSON.parse(readFileSync(join(root, name), 'utf8'));
    const run = (script, args, env = {}) => spawnSync(process.execPath, [
      '--import', 'data:text/javascript,globalThis.fetch%3D()%3D%3Eprocess.exit(77)',
      fileURLToPath(new URL(script, import.meta.url)), ...args,
    ], { encoding: 'utf8', cwd: root, env: { ...process.env, GEMINI_API_KEY: '', GEMINI_CALL_BUDGET: '20', GEMINI_VERIFY_RESERVE: '8', ...env } });
    // Only the packing and report pipeline is mocked here. Browser decoding is exercised separately.
    const image = (width, height, value) => ({
      width, height, jpeg: 'data:image/jpeg;base64,' + Buffer.from([255, 216, value, 255, 217]).toString('base64'),
    });
    const exported = {
      version: 1, jpegQuality: 0.75,
      source: { name: 'synthetic.webm', sha256: 'd'.repeat(64), duration: 4 },
      frames: [
        { id: 'frame-0001', requestedAt: 0.5, pts: 0.508, native: image(1280, 720, 1), current: image(640, 360, 2) },
        { id: 'frame-0002', requestedAt: 1.5, pts: 1.532, native: image(640, 360, 3), current: image(640, 360, 3) },
      ],
    };
    write('export.json', exported);
    write('labels.json', {
      group: 'synthetic',
      steps: [{
        id: 'step1', title: 'Identify the resistor', instruction: 'Locate it', expectedResult: 'Resistor in view',
        requiredObjects: ['resistor'], commonMistakes: [], verificationCriteria: [],
      }],
      single: [
        { id: 'visible', step: 'step1', frame: 'frame-0001', truth: 'READY', visibility: 'visible' },
        { id: 'hidden', step: 'step1', frame: 'frame-0002', truth: 'UNCERTAIN', visibility: 'hidden' },
      ],
    });

    const pack = run('./prepare-vision-pairs.mjs', ['export.json', 'labels.json', 'prepared']);
    assert.equal(pack.status, 0, pack.stderr);
    const cases = read('prepared/cases.json');
    assert.deepEqual(cases.single.map((item) => [item.arm, item.pts]), [
      ['current', 0.508], ['native', 0.508], ['native', 1.532], ['current', 1.532],
    ]);
    const [pair] = read('prepared/pairs.json').pairs;
    assert.notEqual(pair.current.sha256, pair.native.sha256);
    assert.deepEqual(cases.single.map((item) => item.resolutionChanged), [true, true, false, false]);
    assert.equal(pair.annotation.visibility, 'visible');

    const wrongRole = run('./eval-vision.mjs', ['--cases', 'prepared/cases.json']);
    assert.equal(wrongRole.status, 1);
    assert.match(wrongRole.stderr, /require --mode observe/);

    const noReserve = run('./eval-vision.mjs', ['--cases', 'prepared/cases.json', '--mode', 'observe'], { GEMINI_VERIFY_RESERVE: '0' });
    assert.equal(noReserve.status, 1);
    assert.match(noReserve.stderr, /reserve at least eight/);

    const measure = run('./eval-vision.mjs', ['--cases', 'prepared/cases.json', '--mode', 'observe',
      '--save', 'answers.json', '--report', 'fresh.json']);
    assert.equal(measure.status, 0, measure.stderr);
    const replay = run('./eval-vision.mjs', ['--cases', 'prepared/cases.json', '--mode', 'observe',
      '--from', 'answers.json', '--report', 'offline.json']);
    assert.equal(replay.status, 0, replay.stderr);
    const report = read('offline.json');
    assert.equal(report.summary.providerRequestsThisRun, 0);
    assert.deepEqual(report.summary.availability.observe, { planned: 4, answered: 0, providerErrors: 4 });
    assert.deepEqual(report.observations.map(({ pts }) => pts), [0.508, 0.508, 1.532, 1.532]);

    write('export.json', { ...exported, frames: [exported.frames[1], exported.frames[0]] });
    const bad = run('./prepare-vision-pairs.mjs', ['export.json', 'labels.json', 'bad']);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /strictly increasing presented timestamps/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});


test('exporter produces both JPEGs from each presented frame', async () => {
  const html = readFileSync(new URL('../../web/scripts/export-vision-pairs.html', import.meta.url), 'utf8');
  const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const { runInNewContext } = await import('node:vm');
  const file = { name: 'synthetic.webm', size: 3, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer };
  const button = { disabled: false };
  const status = { textContent: '' };
  let submit;
  let output;
  let callback;
  const form = {
    addEventListener: (_, handler) => { submit = handler; },
    querySelector: (selector) => ({
      button,
      '[type=file]': { files: [file] },
      '[type=text]': { value: '0.5, 1.5' },
    })[selector],
  };
  const video = {
    videoWidth: 960, videoHeight: 540, duration: 3, marker: null,
    addEventListener() {}, removeEventListener() {}, removeAttribute() {}, load() {}, pause() {},
    requestVideoFrameCallback(handler) { callback = handler; return 1; },
    cancelVideoFrameCallback() { callback = null; },
    async play() {
      queueMicrotask(() => {
        for (const [index, mediaTime] of [0, 0.525, 1.01, 1.55].entries()) {
          this.marker = index;
          callback?.(0, { mediaTime, presentedFrames: index + 1 });
        }
      });
    },
  };
  runInNewContext(script, {
    crypto: { subtle: { digest: async () => new Uint8Array(32).fill(17).buffer } },
    navigator: { userAgent: 'synthetic' }, Blob, setTimeout() {},
    URL: { createObjectURL(value) { if (value instanceof Blob) output = value; return 'blob:mock'; }, revokeObjectURL() {} },
    document: {
      querySelector: (selector) => ({ form, video, '[role=status]': status })[selector],
      createElement(tag) {
        if (tag === 'a') return { click() {} };
        const canvas = {
          marker: null,
          getContext: () => ({ drawImage(source) { canvas.marker = source.marker; } }),
          toDataURL(_, quality) { return [this.marker, this.width, this.height, quality].join(':'); },
        };
        return canvas;
      },
    },
  });
  await submit({ preventDefault() {} });
  const exported = JSON.parse(await output.text());
  assert.deepEqual(exported.frames.map((f) => [f.pts, f.current.jpeg, f.native.jpeg]), [
    [0.525, '1:640:360:0.75', '1:960:540:0.75'],
    [1.55, '3:640:360:0.75', '3:960:540:0.75'],
  ]);
  assert.equal(status.textContent, 'Exported 2 frame pairs.');
});
