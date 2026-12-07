import type { INestApplication } from '@nestjs/common';
import type { Attempt, MediaAsset, TaskDetail } from '@guidelens/shared';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { createTestApp, ensureUsers, login } from './support/app.js';
import { makePng } from './support/png.js';

const staff = { email: 'attempts-staff@guidelens.local', fullName: 'Attempts Staff', role: 'instructor' as const };
const intern = { email: 'attempts-intern@guidelens.local', fullName: 'Attempts Intern', role: 'intern' as const };
const other = { email: 'attempts-other@guidelens.local', fullName: 'Other Intern', role: 'intern' as const };

describe('Attempts and step proof (e2e)', () => {
  let app: INestApplication<App>;
  let staffCookie: string;
  let internCookie: string;
  let otherCookie: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    await ensureUsers(app, [staff, intern, other]);
    [staffCookie, internCookie, otherCookie] = await Promise.all([
      login(app, staff.email),
      login(app, intern.email),
      login(app, other.email),
    ]);
  });

  afterAll(async () => {
    await app.close();
  });

  async function publishedTask(stepCount: number): Promise<TaskDetail> {
    const created = await http().post('/api/tasks').set('Cookie', staffCookie).send({ title: 'Proof task' }).expect(201);
    const id = (created.body as TaskDetail).id;
    for (let i = 1; i <= stepCount; i++) {
      await http()
        .post(`/api/tasks/${id}/steps`)
        .set('Cookie', staffCookie)
        .send({ title: `Step ${i}`, instruction: `Do thing ${i}`, verificationCriteria: [{ type: 'outcome', condition: 'Step result is visible', mandatory: true }] })
        .expect(201);
    }
    const res = await http().post(`/api/tasks/${id}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(200);
    return res.body as TaskDetail;
  }

  async function upload(cookie: string): Promise<MediaAsset> {
    const res = await http().post('/api/media').set('Cookie', cookie).attach('file', makePng(640, 480), 'proof.png').expect(201);
    return res.body as MediaAsset;
  }

  it('starts once and resumes; only interns start; drafts cannot be started', async () => {
    const task = await publishedTask(2);
    const first = await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: task.id }).expect(201);
    const again = await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: task.id }).expect(200);
    expect((again.body as Attempt).id).toBe((first.body as Attempt).id);
    expect(first.body).toMatchObject({
      taskId: task.id,
      taskTitle: 'Proof task',
      status: 'in_progress',
      currentStepId: task.steps[0]!.id,
      submissions: [],
    });

    await http().post('/api/attempts').set('Cookie', staffCookie).send({ taskId: task.id }).expect(403);
    await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: 'nope' }).expect(400);

    const draft = await http().post('/api/tasks').set('Cookie', staffCookie).send({ title: 'Draft task' }).expect(201);
    await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: (draft.body as TaskDetail).id }).expect(404);

    const mine = await http().get(`/api/attempts?taskId=${task.id}`).set('Cookie', internCookie).expect(200);
    expect(mine.body).toHaveLength(1);
  });

  it('accepts proof per step and allows a retake while pending; proof alone does not advance', async () => {
    const task = await publishedTask(2);
    const [s1, s2] = task.steps;
    const start = await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: task.id }).expect(201);
    const base = `/api/attempts/${(start.body as Attempt).id}`;

    const photo = await upload(internCookie);
    const after1 = await http().post(`${base}/steps/${s1!.id}/submission`).set('Cookie', internCookie).send({ mediaId: photo.id }).expect(201);
    expect(after1.body).toMatchObject({ currentStepId: s1!.id });
    expect((after1.body as Attempt).submissions).toEqual([
      expect.objectContaining({ stepId: s1!.id, status: 'pending', media: expect.objectContaining({ id: photo.id }) }),
    ]);

    // the same file can't be used twice
    await http().post(`${base}/steps/${s2!.id}/submission`).set('Cookie', internCookie).send({ mediaId: photo.id }).expect(409);

    // retake while pending replaces the proof
    const retake = await upload(internCookie);
    const replaced = await http().post(`${base}/steps/${s1!.id}/submission`).set('Cookie', internCookie).send({ mediaId: retake.id }).expect(201);
    expect((replaced.body as Attempt).submissions).toHaveLength(1);
    expect((replaced.body as Attempt).submissions[0]!.media.id).toBe(retake.id);

    const last = await http()
      .post(`${base}/steps/${s2!.id}/submission`)
      .set('Cookie', internCookie)
      .send({ mediaId: (await upload(internCookie)).id })
      .expect(201);
    // pending proof is not approval: the current step stays until verification approves it
    expect(last.body).toMatchObject({ currentStepId: s1!.id, status: 'in_progress' });
    expect((last.body as Attempt).submissions).toHaveLength(2);

    // staff can read it; the intern's proof file is visible to staff
    await http().get(base).set('Cookie', staffCookie).expect(200);
    await http().get(`/api/media/${retake.id}/content`).set('Cookie', staffCookie).expect(200);
  });

  it("refuses someone else's attempt, someone else's file, and steps of another task", async () => {
    const task = await publishedTask(1);
    const otherTask = await publishedTask(1);
    const start = await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: task.id }).expect(201);
    const base = `/api/attempts/${(start.body as Attempt).id}`;
    const step = task.steps[0]!.id;

    await http().get(base).set('Cookie', otherCookie).expect(404);
    const othersFile = await upload(otherCookie);
    await http().post(`${base}/steps/${step}/submission`).set('Cookie', otherCookie).send({ mediaId: othersFile.id }).expect(404);
    await http().post(`${base}/steps/${step}/submission`).set('Cookie', internCookie).send({ mediaId: othersFile.id }).expect(404);
    await http()
      .post(`${base}/steps/${otherTask.steps[0]!.id}/submission`)
      .set('Cookie', internCookie)
      .send({ mediaId: (await upload(internCookie)).id })
      .expect(404);
  });

  it('pins an attempt to its published version: unpublish, edit and republish do not change it', async () => {
    const task = await publishedTask(2);
    const [s1, s2] = task.steps;
    const started = (await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: task.id }).expect(201))
      .body as Attempt;
    expect(started).toMatchObject({ taskVersion: 1, currentStepId: s1!.id });
    expect(started.steps.map((s) => s.title)).toEqual(['Step 1', 'Step 2']);
    const base = `/api/attempts/${started.id}`;
    await http().post(`${base}/steps/${s1!.id}/submission`).set('Cookie', internCookie)
      .send({ mediaId: (await upload(internCookie)).id }).expect(201);

    // staff unpublish, delete step 1, rename step 2, add step 3
    const taskBase = `/api/tasks/${task.id}`;
    await http().post(`${taskBase}/draft`).set('Cookie', staffCookie).expect(200);
    await http().delete(`${taskBase}/steps/${s1!.id}`).set('Cookie', staffCookie).expect(200);
    await http().patch(`${taskBase}/steps/${s2!.id}`).set('Cookie', staffCookie).send({ title: 'Step 2 (edited)' }).expect(200);
    const withThree = (await http().post(`${taskBase}/steps`).set('Cookie', staffCookie)
      .send({ title: 'Step 3', instruction: 'Do thing 3', verificationCriteria: [{ type: 'outcome', condition: 'Done', mandatory: true }] })
      .expect(201)).body as TaskDetail;
    const s3 = withThree.steps.at(-1)!;

    // while unpublished, the running attempt still works on version 1: proof kept, old steps, can submit
    const during = (await http().get(base).set('Cookie', internCookie).expect(200)).body as Attempt;
    expect(during.taskVersion).toBe(1);
    expect(during.steps.map((s) => s.title)).toEqual(['Step 1', 'Step 2']);
    expect(during.submissions.map((s) => s.stepId)).toEqual([s1!.id]);
    const context = (await http().get(`${base}/context`).set('Cookie', internCookie).expect(200)).body;
    expect(context).toMatchObject({ taskVersion: 1, stepCount: 2, step: { id: s1!.id, title: 'Step 1' }, nextStep: { id: s2!.id } });
    await http().post(`${base}/steps/${s3.id}/submission`).set('Cookie', internCookie)
      .send({ mediaId: (await upload(internCookie)).id }).expect(404);
    await http().post('/api/attempts').set('Cookie', otherCookie).send({ taskId: task.id }).expect(404);

    // republish → version 2 for new attempts; the old attempt stays on version 1
    await http().post(`${taskBase}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(200);
    const fresh = (await http().post('/api/attempts').set('Cookie', otherCookie).send({ taskId: task.id }).expect(201))
      .body as Attempt;
    expect(fresh).toMatchObject({ taskVersion: 2, currentStepId: s2!.id });
    expect(fresh.steps.map((s) => s.title)).toEqual(['Step 2 (edited)', 'Step 3']);

    const after = (await http().post(`${base}/steps/${s2!.id}/submission`).set('Cookie', internCookie)
      .send({ mediaId: (await upload(internCookie)).id }).expect(201)).body as Attempt;
    expect(after).toMatchObject({ taskVersion: 1, currentStepId: s1!.id });
    expect(after.steps.map((s) => s.title)).toEqual(['Step 1', 'Step 2']);
    expect(after.submissions).toHaveLength(2);
  });

  it('keeps reference media of a pinned version visible to its intern and undeletable', async () => {
    const created = (await http().post('/api/tasks').set('Cookie', staffCookie).send({ title: 'Media pin task' }).expect(201))
      .body as TaskDetail;
    const taskBase = `/api/tasks/${created.id}`;
    const withStep = (await http().post(`${taskBase}/steps`).set('Cookie', staffCookie)
      .send({ title: 'Step 1', instruction: 'Do it', verificationCriteria: [{ type: 'outcome', condition: 'Done', mandatory: true }] })
      .expect(201)).body as TaskDetail;
    const step = withStep.steps[0]!;
    const reference = await upload(staffCookie);
    await http().post(`${taskBase}/steps/${step.id}/media`).set('Cookie', staffCookie).send({ mediaId: reference.id }).expect(201);
    await http().post(`${taskBase}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(200);

    const attempt = (await http().post('/api/attempts').set('Cookie', internCookie).send({ taskId: created.id }).expect(201))
      .body as Attempt;
    expect(attempt.steps[0]!.media.map((m) => m.id)).toEqual([reference.id]);

    // unpublish and detach: the file is no longer on any live step, but version 1 still shows it
    await http().post(`${taskBase}/draft`).set('Cookie', staffCookie).expect(200);
    await http().delete(`${taskBase}/steps/${step.id}/media/${reference.id}`).set('Cookie', staffCookie).expect(200);
    await http().get(`/api/media/${reference.id}`).set('Cookie', internCookie).expect(200);
    await http().get(`/api/media/${reference.id}`).set('Cookie', otherCookie).expect(404);
    await http().delete(`/api/media/${reference.id}`).set('Cookie', staffCookie).expect(409);
  });
});
