import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('offline evaluation requires the exact captured inputs and complete answers', () => {
  const dir = mkdtempSync(join(tmpdir(), 'guidelens-eval-'));
  const cases = join(dir, 'cases.json');
  const raw = join(dir, 'answers.json');
  const fixture = {
    photos: '.',
    steps: [{
      id: 's1', title: 'Show the part', instruction: 'Show it', expectedResult: 'A visible part',
      commonMistakes: [], requiredObjects: ['part'], references: ['reference.jpg'],
      verificationCriteria: [{ id: 'c1', type: 'object', condition: 'Part visible', mandatory: true }],
    }],
    single: [{ id: 'case1', step: 's1', photo: 'photo.jpg', verify: ['APPROVED'] }],
    sequences: [],
  };
  const write = (path, value) => writeFileSync(path, JSON.stringify(value));
  const photo = join(dir, 'photo.jpg');
  const reference = join(dir, 'reference.jpg');
  const script = fileURLToPath(new URL('./eval-vision.mjs', import.meta.url));
  const noFetch = 'data:text/javascript,' + encodeURIComponent(
    "globalThis.fetch = () => { process.exit(77); };",
  );
  const run = (flags, env = {}) => spawnSync(process.execPath, [
    '--import', noFetch, script, '--cases', cases, '--mode', 'verify', ...flags,
  ], {
    encoding: 'utf8',
    env: { ...process.env, GEMINI_API_KEY: '', GEMINI_VERIFY_MODEL: 'test-primary', ...env },
  });
  const expectFailure = (result, reason) => {
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, reason);
    assert.doesNotMatch(result.stdout, /geminiCallsThisRun/);
  };
  try {
    write(cases, fixture);
    writeFileSync(photo, 'synthetic-current');
    writeFileSync(reference, 'synthetic-reference');
    const capture = run(['--save', raw]);
    assert.equal(capture.status, 0, capture.stderr);
    const exported = JSON.parse(readFileSync(raw, 'utf8'));
    const [key] = Object.keys(exported.answers);
    assert.ok(exported.answers[key].error, 'fresh run with no key records an unavailable result');
    exported.answers[key] = {
      data: {
        checks: [{ criterionId: 'c1', result: 'PASS', evidence: 'Visible', confidence: 0.9 }],
        correctiveInstruction: null,
      },
      model: 'test-primary', latencyMs: 1, fallback: false,
    };
    write(raw, exported);
    const matched = run(['--from', raw, '--confirm', '3']);
    assert.equal(matched.status, 0, matched.stderr);
    assert.match(matched.stdout, /"geminiCallsThisRun": 0/);
    assert.match(matched.stdout, /"correct": "1\/1/);

    writeFileSync(photo, 'changed');
    expectFailure(run(['--from', raw]), /No matching saved answer/);
    writeFileSync(photo, 'synthetic-current');

    writeFileSync(reference, 'changed');
    expectFailure(run(['--from', raw]), /No matching saved answer/);
    writeFileSync(reference, 'synthetic-reference');

    write(cases, { ...fixture, steps: [{ ...fixture.steps[0], instruction: 'Different instruction' }] });
    expectFailure(run(['--from', raw]), /No matching saved answer/);
    write(cases, fixture);

    expectFailure(run(['--from', raw], { GEMINI_VERIFY_MODEL: 'other' }), /model configuration/);
    write(raw, { ...exported, answers: {} });
    expectFailure(run(['--from', raw]), /No matching saved answer/);
    write(raw, { answers: exported.answers });
    expectFailure(run(['--from', raw]), /Unsupported saved-answer export/);
    write(raw, null);
    expectFailure(run(['--from', raw]), /Unsupported saved-answer export/);
    write(cases, { ...fixture, single: [fixture.single[0], fixture.single[0]] });
    expectFailure(run(['--save', raw]), /case IDs must be unique/);
    write(cases, fixture);
    rmSync(photo);
    expectFailure(run(['--save', raw]), /Missing selected media/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
