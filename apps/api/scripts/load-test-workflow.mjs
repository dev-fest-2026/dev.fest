// Publishes a hand-written test workflow (e.g. docs/visual-perception/finger-cases.json) through the
// running API as the demo instructor, so a controlled live test needs no ingestion call to Gemini.
// Development only: it signs in with the seed password from .env.development (never printed).
//
//   node --env-file=.env.development scripts/load-test-workflow.mjs --cases ../../docs/visual-perception/finger-cases.json
//
// Does nothing if a published task with the same title exists.
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    cases: { type: 'string' },
    api: { type: 'string', default: `http://localhost:${process.env.PORT ?? 4000}/api` },
    email: { type: 'string', default: 'instructor@guidelens.local' },
  },
});
if (!args.cases || !process.env.SEED_USER_PASSWORD) {
  console.error('Usage: node --env-file=.env.development scripts/load-test-workflow.mjs --cases <cases.json>');
  process.exit(2);
}
const fixture = JSON.parse(readFileSync(args.cases, 'utf8'));
if (!fixture.task?.title) throw new Error('The fixture needs task.title');

const login = await fetch(`${args.api}/auth/login`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email: args.email, password: process.env.SEED_USER_PASSWORD }),
});
if (!login.ok) throw new Error(`Sign-in failed (${login.status}). Is the API running and seeded?`);
const cookie = login.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');

async function api(path, method = 'GET', json) {
  const res = await fetch(`${args.api}${path}`, {
    method,
    headers: { cookie, ...(json ? { 'Content-Type': 'application/json' } : {}) },
    body: json ? JSON.stringify(json) : undefined,
  });
  const body = await res.json().catch(() => undefined);
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(body)}`);
  return body;
}

const listed = await api('/tasks');
const existing = (listed.items ?? listed).find((t) => t.title === fixture.task.title && t.status === 'published');
if (existing) {
  console.log(`Already published: ${existing.title} (${existing.id})`);
  process.exit(0);
}

const task = await api('/tasks', 'POST', fixture.task);
for (const s of fixture.steps) {
  await api(`/tasks/${task.id}/steps`, 'POST', {
    title: s.title,
    instruction: s.instruction,
    expectedResult: s.expectedResult,
    requiredObjects: s.requiredObjects,
    verificationCriteria: s.verificationCriteria.map(({ type, condition, mandatory }) => ({ type, condition, mandatory })),
    manualChecks: s.manualChecks,
    commonMistakes: s.commonMistakes,
  });
}
await api(`/tasks/${task.id}/publish`, 'POST', { reviewConfirmed: true });
console.log(`Published: ${fixture.task.title} (${task.id}), ${fixture.steps.length} steps`);
