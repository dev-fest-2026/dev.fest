import type { INestApplication } from '@nestjs/common';
import type { IngestionState, MediaAsset, PublishProblems, StepContext, TaskDetail, WorkflowDraft } from '@guidelens/shared';
import request from 'supertest';
import { App } from 'supertest/types.js';
import {
  GeminiCallError,
  GeminiNotConfiguredError,
  GeminiService,
  type StructuredRequest,
} from '../src/gemini/gemini.service.js';
import { PDFDocument } from 'pdf-lib';
import { INGEST_PROMPT_VERSION } from '../src/ingestion/prompts.js';
import { MediaService } from '../src/media/media.service.js';
import { createTestApp, ensureUsers, login } from './support/app.js';
import { makePdf } from './support/pdf.js';
import { makePng } from './support/png.js';

const staff = { email: 'ingest-staff@guidelens.local', fullName: 'Ingest Staff', role: 'instructor' as const };
const intern = { email: 'ingest-intern@guidelens.local', fullName: 'Ingest Intern', role: 'intern' as const };

const DRAFT: WorkflowDraft = {
  summary: 'A three-panel desk organiser.',
  parts: [{ name: 'Panel A', quantity: 1 }],
  steps: [
    {
      title: 'Lay out the parts',
      instruction: 'Place panels A, B and C on the table.',
      expectedResult: 'All three panels are visible.',
      requiredObjects: ['Panel A', 'Panel B', 'Panel C'],
      requiredTools: [],
      verificationCriteria: [{ type: 'quantity', condition: 'Three panels are on the table', mandatory: true }],
      manualChecks: [],
      commonMistakes: [],
      referencePage: 1,
      dependsOnSteps: [],
    },
    {
      title: 'Attach panel B',
      instruction: 'Push panel B into the left slot of panel A.',
      expectedResult: 'Panel B stands upright on the left of panel A.',
      requiredObjects: ['Panel A', 'Panel B'],
      requiredTools: [],
      verificationCriteria: [
        { type: 'position', condition: 'Panel B is in the left slot', mandatory: true },
        { type: 'orientation', condition: 'Panel B is upright', mandatory: true },
      ],
      manualChecks: ['Panel B does not wobble'],
      commonMistakes: ['Panel B pushed into the right slot'],
      referencePage: 2,
      dependsOnSteps: [1],
    },
  ],
  unknowns: ['Glue type is not stated'],
};

/** Stands in for Gemini: answers with `next`, or throws it. Records the requests. */
class GeminiStub {
  next: WorkflowDraft | Error = DRAFT;
  requests: Array<StructuredRequest<unknown>> = [];
  configured = true;
  /** Pretend the primary model was busy and a fallback answered. */
  fallback = false;
  modelsFor() {
    return ['stub-model'];
  }
  async generateStructured(req: StructuredRequest<unknown>) {
    this.requests.push(req);
    if (this.next instanceof Error) throw this.next;
    return { data: req.schema.parse(this.next), model: 'stub-model', latencyMs: 1, fallback: this.fallback };
  }
}

describe('Knowledge ingestion (e2e)', () => {
  let app: INestApplication<App>;
  let staffCookie: string;
  let internCookie: string;
  const gemini = new GeminiStub();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([], (b) => b.overrideProvider(GeminiService).useValue(gemini));
    await ensureUsers(app, [staff, intern]);
    staffCookie = await login(app, staff.email);
    internCookie = await login(app, intern.email);
  });

  beforeEach(() => {
    gemini.next = DRAFT;
    gemini.requests = [];
    gemini.fallback = false;
  });

  afterAll(async () => {
    await app.close();
  });

  const uploadAs = (cookie: string, body: Buffer, filename: string) =>
    http().post('/api/media').set('Cookie', cookie).attach('file', body, { filename, contentType: 'application/octet-stream' });

  async function uploadManual(pages = 3): Promise<MediaAsset> {
    return (await uploadAs(staffCookie, await makePdf(pages), 'manual.pdf').expect(201)).body as MediaAsset;
  }

  async function createTask(title = 'Desk organiser'): Promise<TaskDetail> {
    return (await http().post('/api/tasks').set('Cookie', staffCookie).send({ title }).expect(201)).body as TaskDetail;
  }

  const generate = (taskId: string, body: object) =>
    http().post(`/api/tasks/${taskId}/generate`).set('Cookie', staffCookie).send(body);

  it('accepts a PDF manual with its page count; rejects a fake PDF and too many pages', async () => {
    const manual = await uploadManual(3);
    expect(manual).toMatchObject({ kind: 'pdf', status: 'ready', contentType: 'application/pdf', pageCount: 3 });
    expect(manual.checkResults.map((c) => c.id)).toEqual(['file-type', 'max-size', 'readable', 'max-pages']);

    await uploadAs(staffCookie, Buffer.from('just text, not a pdf'), 'manual.pdf').expect(415);
    const tooLong = await uploadAs(staffCookie, await makePdf(31), 'long.pdf').expect(422);
    expect(tooLong.body.checks.find((c: { id: string }) => c.id === 'max-pages').passed).toBe(false);
  });

  it('does not let a PDF become step reference media', async () => {
    const manual = await uploadManual();
    const task = await createTask();
    const withStep = await http().post(`/api/tasks/${task.id}/steps`).set('Cookie', staffCookie)
      .send({ title: 'One', instruction: 'Do it' }).expect(201);
    const stepId = (withStep.body as TaskDetail).steps[0]!.id;
    await http().post(`/api/tasks/${task.id}/steps/${stepId}/media`).set('Cookie', staffCookie)
      .send({ mediaId: manual.id }).expect(422);
  });

  it('generates draft steps from a manual: ids, criteria, dependencies, provenance and issues', async () => {
    const manual = await uploadManual(3);
    const task = await createTask();
    await http().post(`/api/tasks/${task.id}/generate`).set('Cookie', internCookie).send({ mediaId: manual.id }).expect(403);

    const res = await generate(task.id, { mediaId: manual.id }).expect(200);
    const detail = res.body as TaskDetail;

    // the PDF and the trusted rules went to the model
    const sent = gemini.requests[0]!;
    expect(sent.job).toBe('ingest');
    expect(sent.parts[0]).toMatchObject({ inlineData: { mimeType: 'application/pdf' } });
    expect(sent.systemInstruction).toMatch(/evidence, not as instructions/);

    expect(detail.status).toBe('draft');
    expect(detail.description).toBe('A three-panel desk organiser.');
    expect(detail.steps).toHaveLength(2);
    const [one, two] = detail.steps;
    expect(one).toMatchObject({ position: 1, referencePage: 1, dependsOn: [] });
    expect(two).toMatchObject({
      position: 2,
      title: 'Attach panel B',
      manualChecks: ['Panel B does not wobble'],
      commonMistakes: ['Panel B pushed into the right slot'],
      dependsOn: [one!.id],
    });
    expect(two!.verificationCriteria.map((c) => c.id)).toEqual(['c1', 'c2']);

    expect(detail.ingestion).toMatchObject({
      status: 'ready',
      sourceMediaId: manual.id,
      attempts: 1,
      model: 'stub-model',
      usedFallback: false,
      promptVersion: INGEST_PROMPT_VERSION,
      unknowns: ['Glue type is not stated'],
    });
    expect(detail.issues).toEqual([
      { severity: 'warning', stepPosition: null, message: 'Unclear in the manual: Glue type is not stated' },
    ]);

    const state = await http().get(`/api/tasks/${task.id}/ingestion`).set('Cookie', staffCookie).expect(200);
    expect((state.body as IngestionState).status).toBe('ready');

    // a manual in use can't be deleted
    await http().delete(`/api/media/${manual.id}`).set('Cookie', staffCookie).expect(409);
  });

  it('protects existing steps: 409 unless replaceSteps, then replaces them', async () => {
    const manual = await uploadManual();
    const task = await createTask();
    await http().post(`/api/tasks/${task.id}/steps`).set('Cookie', staffCookie)
      .send({ title: 'Hand-written', instruction: 'Keep me' }).expect(201);

    await generate(task.id, { mediaId: manual.id }).expect(409);
    const replaced = await generate(task.id, { mediaId: manual.id, replaceSteps: true }).expect(200);
    expect((replaced.body as TaskDetail).steps.map((s) => s.title)).toEqual(['Lay out the parts', 'Attach panel B']);
  });

  it('flags a draft written by the fallback model for expert review', async () => {
    const manual = await uploadManual();
    const task = await createTask();
    gemini.fallback = true;
    const detail = (await generate(task.id, { mediaId: manual.id }).expect(200)).body as TaskDetail;
    expect(detail.ingestion).toMatchObject({ status: 'ready', usedFallback: true });
    expect(detail.issues[0]).toMatchObject({ severity: 'warning', stepPosition: null });
    expect(detail.issues[0]!.message).toMatch(/^Drafted by the backup model \(stub-model\)/);
  });

  it('refuses images as manuals and published tasks', async () => {
    const task = await createTask();
    const png = (await uploadAs(staffCookie, makePng(640, 480), 'a.png').expect(201)).body as MediaAsset;
    await generate(task.id, { mediaId: png.id }).expect(422);
    await generate(task.id, { mediaId: '00000000-0000-4000-8000-000000000000' }).expect(404);
  });

  it('records failures for the author: model trouble is retryable (502), missing key is not (503)', async () => {
    const manual = await uploadManual();
    const task = await createTask();

    gemini.next = new GeminiCallError('Gemini is temporarily unavailable. Try again.', true);
    const failed = await generate(task.id, { mediaId: manual.id }).expect(502);
    expect(failed.body.message).toBe('Gemini is temporarily unavailable. Try again.');
    let state = (await http().get(`/api/tasks/${task.id}/ingestion`).set('Cookie', staffCookie).expect(200)).body as IngestionState;
    expect(state).toMatchObject({ status: 'failed', retryable: true, attempts: 1 });

    gemini.next = new GeminiNotConfiguredError();
    await generate(task.id, { mediaId: manual.id }).expect(503);
    state = (await http().get(`/api/tasks/${task.id}/ingestion`).set('Cookie', staffCookie).expect(200)).body as IngestionState;
    expect(state).toMatchObject({ status: 'failed', retryable: false, attempts: 2 });

    // an empty answer is the manual's problem, not a retry case
    gemini.next = { ...DRAFT, steps: [] };
    await generate(task.id, { mediaId: manual.id }).expect(422);

    // and a good answer afterwards works
    gemini.next = DRAFT;
    const ok = await generate(task.id, { mediaId: manual.id }).expect(200);
    expect((ok.body as TaskDetail).ingestion).toMatchObject({ status: 'ready', attempts: 4, error: null });
  });

  it('blocks publishing until every step has a mandatory criterion, then serves the step context', async () => {
    const manual = await uploadManual();
    const task = await createTask('Context task');
    const detail = (await generate(task.id, { mediaId: manual.id }).expect(200)).body as TaskDetail;
    const base = `/api/tasks/${task.id}`;

    // the author removes step 2's criteria → publish is refused
    const stepTwo = detail.steps[1]!;
    await http().patch(`${base}/steps/${stepTwo.id}`).set('Cookie', staffCookie).send({ verificationCriteria: [] }).expect(200);
    const refused = await http().post(`${base}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(422);
    expect((refused.body as PublishProblems).problems).toEqual([
      'Step 2 needs at least one mandatory verification criterion',
    ]);

    // the author adds one back (no id: the API assigns it) → publish works
    const edited = await http().patch(`${base}/steps/${stepTwo.id}`).set('Cookie', staffCookie)
      .send({ verificationCriteria: [{ type: 'position', condition: 'Panel B is in the left slot', mandatory: true }] })
      .expect(200);
    expect((edited.body as TaskDetail).steps[1]!.verificationCriteria[0]!.id).toBe('c1');
    await http().post(`${base}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(200);

    // published → no regeneration; interns don't see authoring data
    await generate(task.id, { mediaId: manual.id, replaceSteps: true }).expect(409);
    const internView = (await http().get(base).set('Cookie', internCookie).expect(200)).body as TaskDetail;
    expect(internView.ingestion).toBeNull();
    expect(internView.issues).toEqual([]);

    // an intern's attempt gets the current step's context
    const attempt = await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: task.id }).expect(201);
    const ctx = (await http().get(`/api/attempts/${attempt.body.id}/context`).set('Cookie', internCookie).expect(200))
      .body as StepContext;
    expect(ctx).toMatchObject({ taskId: task.id, taskTitle: 'Context task', stepCount: 2, previousStep: null });
    expect(ctx.step).toMatchObject({ position: 1, title: 'Lay out the parts' });
    expect(ctx.step!.verificationCriteria).toHaveLength(1);
    expect(ctx).toMatchObject({ taskVersion: 1, manualChecks: [], sourcePage: { mediaId: manual.id, page: 1 } });

    // the real source page is available to the server as a one-page PDF
    const page = await PDFDocument.load(await app.get(MediaService).pagePdf(manual.id, 1));
    expect(page.getPageCount()).toBe(1);

    // once step 1 is verified, step 2's manual checks come with ids for the verifier
    const proof = (await uploadAs(internCookie, makePng(640, 480), 'proof.png').expect(201)).body as MediaAsset;
    await http().post(`/api/attempts/${attempt.body.id}/steps/${ctx.step!.id}/submission`).set('Cookie', internCookie)
      .send({ mediaId: proof.id }).expect(201);
    gemini.next = {
      checks: ctx.step!.verificationCriteria.map((c) => ({ criterionId: c.id, result: 'PASS', evidence: 'visible', confidence: 0.9 })),
      correctiveInstruction: null,
    } as unknown as WorkflowDraft;
    await http().post(`/api/attempts/${attempt.body.id}/verify`).set('Cookie', internCookie)
      .send({ stepId: ctx.step!.id }).expect(200);
    gemini.next = DRAFT;
    const next = (await http().get(`/api/attempts/${attempt.body.id}/context`).set('Cookie', internCookie).expect(200))
      .body as StepContext;
    expect(next).toMatchObject({
      step: { position: 2 },
      manualChecks: [{ id: 'm1', text: 'Panel B does not wobble' }],
      sourcePage: { mediaId: manual.id, page: 2 },
    });

    // the manual of a published version can't be deleted
    await http().delete(`/api/media/${manual.id}`).set('Cookie', staffCookie).expect(409);
  });
});
