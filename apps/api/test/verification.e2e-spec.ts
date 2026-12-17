import type { INestApplication } from '@nestjs/common';
import {
  partsReportSchema,
  type Attempt,
  type JudgeModelOutput,
  type MediaAsset,
  type ObservationResult,
  type PartsReport,
  type StepContext,
  type TaskDetail,
  type VerificationModelOutput,
  type VerificationResult,
} from '@guidelens/shared';
import request from 'supertest';
import { App } from 'supertest/types.js';
import {
  GeminiBudgetError,
  GeminiCallError,
  GeminiService,
  type StructuredRequest,
} from '../src/gemini/gemini.service.js';
import { createTestApp, ensureUsers, login } from './support/app.js';
import { makePng } from './support/png.js';

const staff = {
  email: 'verify-staff@guidelens.local',
  fullName: 'Verify Staff',
  role: 'instructor' as const,
};
const intern = {
  email: 'verify-intern@guidelens.local',
  fullName: 'Verify Intern',
  role: 'intern' as const,
};

const answer = (
  result: 'PASS' | 'FAIL' | 'UNCERTAIN',
  fix: string | null = null,
): VerificationModelOutput => ({
  checks: [
    { criterionId: 'c1', result, evidence: 'seen in photo', confidence: 0.9 },
  ],
  correctiveInstruction: fix,
});

/** Stands in for Gemini: answers with `next`, or throws it. */
class GeminiStub {
  next: VerificationModelOutput | { report: PartsReport; judgement: JudgeModelOutput } | Error =
    answer('PASS');
  requests: Array<StructuredRequest<unknown>> = [];
  /** Holds the answer this long (to test overlapping calls). */
  delayMs = 0;
  waitForAnswer?: Promise<void>;
  fallback = false;
  async generateStructured(req: StructuredRequest<unknown>) {
    this.requests.push(req);
    await this.waitForAnswer;
    if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.next instanceof Error) throw this.next;
    const response = 'report' in this.next
      ? (req.schema === partsReportSchema ? this.next.report : this.next.judgement)
      : this.next;
    return {
      data: req.schema.parse(response),
      model: 'stub-model',
      latencyMs: 1,
      fallback: this.fallback,
    };
  }
}

describe('Step verification and progression (e2e)', () => {
  let app: INestApplication<App>;
  let staffCookie: string;
  let internCookie: string;
  const gemini = new GeminiStub();
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp([], (b) =>
      b.overrideProvider(GeminiService).useValue(gemini),
    );
    await ensureUsers(app, [staff, intern]);
    [staffCookie, internCookie] = await Promise.all([
      login(app, staff.email),
      login(app, intern.email),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  async function start(): Promise<{ attempt: Attempt; base: string }> {
    const created = await http()
      .post('/api/tasks')
      .set('Cookie', staffCookie)
      .send({ title: 'Verify task' })
      .expect(201);
    const id = (created.body as TaskDetail).id;
    for (const i of [1, 2]) {
      await http()
        .post(`/api/tasks/${id}/steps`)
        .set('Cookie', staffCookie)
        .send({
          title: `Step ${i}`,
          instruction: `Do thing ${i}`,
          verificationCriteria: [
            {
              type: 'outcome',
              condition: `Result ${i} is visible`,
              mandatory: true,
            },
          ],
          manualChecks: i === 1 ? ['The screw is tight'] : [],
          commonMistakes: ['Skipping the washer'],
        })
        .expect(201);
    }
    await http()
      .post(`/api/tasks/${id}/publish`)
      .set('Cookie', staffCookie)
      .send({ reviewConfirmed: true })
      .expect(200);
    const attempt = (
      await http()
        .post('/api/attempts')
        .set('Cookie', internCookie)
        .send({ taskId: id })
        .expect(201)
    ).body as Attempt;
    return { attempt, base: `/api/attempts/${attempt.id}` };
  }

  async function sendPhoto(base: string, stepId: string): Promise<void> {
    const photo = (
      await http()
        .post('/api/media')
        .set('Cookie', internCookie)
        .attach('file', makePng(640, 480), 'proof.png')
        .expect(201)
    ).body as MediaAsset;
    await http()
      .post(`${base}/steps/${stepId}/submission`)
      .set('Cookie', internCookie)
      .send({ mediaId: photo.id })
      .expect(201);
  }

  const verify = (base: string, body: object, status = 200) =>
    http()
      .post(`${base}/verify`)
      .set('Cookie', internCookie)
      .send(body)
      .expect(status);

  it('gives the context ids for manual checks, common mistakes and the next step', async () => {
    const { base, attempt } = await start();
    const context = (
      await http()
        .get(`${base}/context`)
        .set('Cookie', internCookie)
        .expect(200)
    ).body as StepContext;
    expect(context).toMatchObject({
      manualChecks: [{ id: 'm1', text: 'The screw is tight' }],
      commonMistakes: [{ id: 'x1', text: 'Skipping the washer' }],
      nextStep: {
        id: attempt.steps[1]!.id,
        title: 'Step 2',
        instruction: 'Do thing 2',
      },
    });
  });

  it('approves and advances only on APPROVED; completes the attempt after the last step', async () => {
    const { attempt, base } = await start();
    const [s1, s2] = attempt.steps;

    await verify(base, { stepId: s1!.id }, 409); // no photo yet
    await sendPhoto(base, s1!.id);
    await verify(base, { stepId: s2!.id }, 409); // not the current step
    gemini.requests = [];

    // manual checks unconfirmed: no model call, nothing changes
    const confirm = (await verify(base, { stepId: s1!.id }))
      .body as VerificationResult;
    expect(confirm).toMatchObject({
      outcome: 'NEEDS_CONFIRMATION',
      unconfirmedManualChecks: ['m1'],
    });
    expect(gemini.requests).toHaveLength(0);

    // unclear photo: stays pending on the same step
    gemini.next = answer('UNCERTAIN');
    const unclear = (
      await verify(base, { stepId: s1!.id, confirmedManualChecks: ['m1'] })
    ).body as VerificationResult;
    expect(unclear).toMatchObject({
      outcome: 'INSUFFICIENT_EVIDENCE',
      attempt: { currentStepId: s1!.id },
    });
    expect(unclear.attempt.submissions[0]).toMatchObject({ status: 'pending' });

    // wrong: rejected with the fix as the note, same step; a new photo is needed
    gemini.next = answer('FAIL', 'Add the washer');
    const wrong = (
      await verify(base, { stepId: s1!.id, confirmedManualChecks: ['m1'] })
    ).body as VerificationResult;
    expect(wrong).toMatchObject({
      outcome: 'REJECTED',
      message: 'Add the washer',
      attempt: { currentStepId: s1!.id },
    });
    expect(wrong.attempt.submissions[0]).toMatchObject({
      status: 'rejected',
      reviewerNote: 'Add the washer',
    });
    await verify(base, { stepId: s1!.id, confirmedManualChecks: ['m1'] }, 409);

    // a model failure is never a pass
    await sendPhoto(base, s1!.id);
    gemini.next = new GeminiCallError('quota', true);
    await verify(base, { stepId: s1!.id, confirmedManualChecks: ['m1'] }, 502);

    gemini.next = answer('PASS');
    const ok = (
      await verify(base, { stepId: s1!.id, confirmedManualChecks: ['m1'] })
    ).body as VerificationResult;
    expect(ok).toMatchObject({
      outcome: 'APPROVED',
      attempt: { currentStepId: s2!.id, status: 'in_progress' },
    });
    const parts = gemini.requests.at(-1)!.parts;
    expect(parts.some((p) => p.inlineData?.mimeType === 'image/png')).toBe(
      true,
    );

    await sendPhoto(base, s2!.id);
    const last = (await verify(base, { stepId: s2!.id }))
      .body as VerificationResult;
    expect(last).toMatchObject({
      outcome: 'APPROVED',
      attempt: { currentStepId: null, status: 'completed' },
    });
    expect(last.attempt.completedAt).not.toBeNull();
    await verify(base, { stepId: s2!.id }, 409);
  });

  it('leaves a fallback-only pass pending and advances after a primary-model retry', async () => {
    const { attempt, base } = await start();
    const [first, second] = attempt.steps;
    const requestBody = { stepId: first!.id, confirmedManualChecks: ['m1'] };
    await sendPhoto(base, first!.id);
    gemini.next = answer('PASS');
    gemini.fallback = true;
    let fallbackResult: VerificationResult;
    try {
      fallbackResult = (await verify(base, requestBody)).body as VerificationResult;
    } finally {
      gemini.fallback = false;
    }

    const saved = (
      await http().get(base).set('Cookie', internCookie).expect(200)
    ).body as Attempt;
    expect({
      outcome: fallbackResult.outcome,
      currentStepId: saved.currentStepId,
      submissionStatus: saved.submissions[0]?.status,
    }).toEqual({
      outcome: 'INSUFFICIENT_EVIDENCE',
      currentStepId: first!.id,
      submissionStatus: 'pending',
    });
    expect(fallbackResult.message).toMatch(/try again/i);

    const primary = (await verify(base, requestBody)).body as VerificationResult;
    expect(primary).toMatchObject({
      outcome: 'APPROVED',
      attempt: { currentStepId: second!.id },
    });
  });

  it('holds the step when the checked proof is replaced during verification', async () => {
    const { attempt, base } = await start();
    const stepId = attempt.steps[0]!.id;
    await sendPhoto(base, stepId);
    gemini.next = answer('PASS');
    let releaseAnswer!: () => void;
    gemini.waitForAnswer = new Promise<void>((resolve) => { releaseAnswer = resolve; });
    const before = gemini.requests.length;
    const checking = verify(base, { stepId, confirmedManualChecks: ['m1'] }, 409).then((r) => r);
    try {
      await vi.waitFor(() => expect(gemini.requests.length).toBe(before + 1));
      await sendPhoto(base, stepId);
    } finally {
      releaseAnswer();
      gemini.waitForAnswer = undefined;
      await checking;
    }
    const after = (await http().get(base).set('Cookie', internCookie).expect(200)).body as Attempt;
    expect(after.currentStepId).toBe(stepId);
    const verified = (await verify(base, { stepId, confirmedManualChecks: ['m1'] })).body as VerificationResult;
    expect(verified.outcome).toBe('APPROVED');
  });

  it('only the intern who owns the attempt can verify', async () => {
    const { attempt, base } = await start();
    await sendPhoto(base, attempt.steps[0]!.id);
    await http()
      .post(`${base}/verify`)
      .set('Cookie', staffCookie)
      .send({ stepId: attempt.steps[0]!.id })
      .expect(403);
    await verify(base, { stepId: 'nope' }, 400);
  });

  describe('observe (advisory)', () => {
    // A tiny valid JPEG header is enough: the stub never decodes it.
    const frame = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]).toString('base64');
    const observe = (base: string, body: object, status = 200) =>
      http().post(`${base}/observe`).set('Cookie', internCookie).send(body).expect(status);

    it('confirms readiness over two frames with the echoed memory, and never advances', async () => {
      const { attempt, base } = await start();
      const [s1, s2] = attempt.steps;
      gemini.next = {
        report: { visibility: 'GOOD', activity: 'IDLE', objects: [], parts: [], change: null },
        judgement: {
          partChecks: [],
          criteria: [{ criterionId: 'c1', status: 'SATISFIED', evidence: 'Result 1 is visible' }],
          stepStarted: true,
          mistake: null,
          viewRequest: null,
          guide: null,
        },
      };
      const first = (await observe(base, { stepId: s1!.id, frame })).body as ObservationResult;
      expect(first).toMatchObject({ phase: 'IN_PROGRESS', message: null, memory: { observations: 1 } });
      const second = (await observe(base, { stepId: s1!.id, frame, memory: first.memory })).body as ObservationResult;
      expect(second).toMatchObject({ phase: 'READY_TO_VERIFY', memory: { observations: 2 } });
      expect(second.message).toBeTruthy();
      const after = (await http().get(base).set('Cookie', internCookie).expect(200)).body as Attempt;
      expect(after.currentStepId).toBe(s1!.id);

      await observe(base, { stepId: s2!.id, frame }, 409); // not the current step
      await observe(base, { stepId: s1!.id, frame: Buffer.alloc(200).toString('base64') }, 400); // not a JPEG
      // While a check runs, observation is refused without a model request.
      await sendPhoto(base, s1!.id);
      gemini.next = answer('UNCERTAIN');
      gemini.delayMs = 300;
      const before = gemini.requests.length;
      const checking = verify(base, { stepId: s1!.id, confirmedManualChecks: ['m1'] }).then((r) => r); // sends it
      await vi.waitFor(() => expect(gemini.requests.length).toBe(before + 1)); // its model call is in flight
      await observe(base, { stepId: s1!.id, frame }, 409);
      expect(gemini.requests.length).toBe(before + 1);
      await checking;
      gemini.delayMs = 0;

      gemini.next = new GeminiBudgetError('used up');
      await observe(base, { stepId: s1!.id, frame }, 429);
      gemini.next = answer('PASS');
    });
  });
});
