import type { INestApplication } from '@nestjs/common';
import type { MediaAsset, PublishProblems, TaskDetail, TaskSummary } from '@guidelens/shared';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { createTestApp, ensureUsers, login } from './support/app.js';
import { makePng } from './support/png.js';

const staff = { email: 'tasks-staff@guidelens.local', fullName: 'Tasks Staff', role: 'admin' as const };
const intern = { email: 'tasks-intern@guidelens.local', fullName: 'Tasks Intern', role: 'intern' as const };

describe('Tasks and steps (e2e)', () => {
  let app: INestApplication<App>;
  let staffCookie: string;
  let internCookie: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
    await ensureUsers(app, [staff, intern]);
    staffCookie = await login(app, staff.email);
    internCookie = await login(app, intern.email);
  });

  afterAll(async () => {
    await app.close();
  });

  async function createTask(title = 'Change a tyre') {
    const res = await http()
      .post('/api/tasks')
      .set('Cookie', staffCookie)
      .send({ title, description: 'Training task' })
      .expect(201);
    return res.body as TaskDetail;
  }

  it('lets only staff create tasks, and validates the body', async () => {
    await http().post('/api/tasks').set('Cookie', internCookie).send({ title: 'Nope' }).expect(403);
    await http().post('/api/tasks').set('Cookie', staffCookie).send({ title: 'x' }).expect(400);
    const task = await createTask();
    expect(task).toMatchObject({ status: 'draft', stepCount: 0, steps: [] });
  });

  it('builds, reorders, publishes and locks a task; interns see it only once published', async () => {
    const task = await createTask('Full flow task');
    const base = `/api/tasks/${task.id}`;

    // interns can't see drafts
    await http().get(base).set('Cookie', internCookie).expect(404);

    // publishing needs the author's explicit review confirmation
    await http().post(`${base}/publish`).set('Cookie', staffCookie).expect(400);
    await http().post(`${base}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: false }).expect(400);

    // publishing an empty task explains why not
    const empty = await http().post(`${base}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(422);
    expect((empty.body as PublishProblems).problems).toEqual(['Add at least one step']);

    // two steps, numbered in order
    await http().post(`${base}/steps`).set('Cookie', staffCookie)
      .send({ title: 'Loosen nuts', instruction: 'Half a turn each', verificationCriteria: [{ type: 'outcome', condition: 'Step result is visible', mandatory: true }] }).expect(201);
    const two = await http().post(`${base}/steps`).set('Cookie', staffCookie)
      .send({ title: 'Jack up', instruction: 'At the jacking point', expectedResult: 'Tyre off the ground', verificationCriteria: [{ type: 'outcome', condition: 'Step result is visible', mandatory: true }] })
      .expect(201);
    const [first, second] = (two.body as TaskDetail).steps;
    expect([first!.position, second!.position]).toEqual([1, 2]);

    // reorder: must list every step once
    await http().put(`${base}/steps/order`).set('Cookie', staffCookie)
      .send({ stepIds: [second!.id] }).expect(400);
    const reordered = await http().put(`${base}/steps/order`).set('Cookie', staffCookie)
      .send({ stepIds: [second!.id, first!.id] }).expect(200);
    expect((reordered.body as TaskDetail).steps.map((s) => s.title)).toEqual(['Jack up', 'Loosen nuts']);

    // attach a reference photo to the first step
    const uploaded = await http().post('/api/media').set('Cookie', staffCookie)
      .attach('file', makePng(800, 600), 'jack.png').expect(201);
    const media = uploaded.body as MediaAsset;
    const attached = await http().post(`${base}/steps/${second!.id}/media`).set('Cookie', staffCookie)
      .send({ mediaId: media.id }).expect(201);
    expect((attached.body as TaskDetail).steps[0]!.media.map((m) => m.id)).toEqual([media.id]);

    // a file in use can't be deleted
    await http().delete(`/api/media/${media.id}`).set('Cookie', staffCookie).expect(409);

    // publish → interns can see it and its reference media
    const published = await http().post(`${base}/publish`).set('Cookie', staffCookie).send({ reviewConfirmed: true }).expect(200);
    expect((published.body as TaskDetail).status).toBe('published');
    const list = await http().get('/api/tasks').set('Cookie', internCookie).expect(200);
    expect((list.body as TaskSummary[]).find((t) => t.id === task.id)).toMatchObject({ stepCount: 2 });
    await http().get(base).set('Cookie', internCookie).expect(200);
    await http().get(media.contentPath).set('Cookie', internCookie).expect(200);

    // published tasks are locked
    await http().patch(base).set('Cookie', staffCookie).send({ title: 'Renamed' }).expect(409);
    await http().post(`${base}/steps`).set('Cookie', staffCookie)
      .send({ title: 'More', instruction: 'x' }).expect(409);
    await http().delete(base).set('Cookie', staffCookie).expect(409);

    // back to draft → editable again, hidden from interns
    await http().post(`${base}/draft`).set('Cookie', staffCookie).expect(200);
    await http().get(base).set('Cookie', internCookie).expect(404);
    const renamed = await http().patch(base).set('Cookie', staffCookie).send({ title: 'Renamed task' }).expect(200);
    expect((renamed.body as TaskDetail).title).toBe('Renamed task');

    // removing a step renumbers the rest
    const afterRemove = await http().delete(`${base}/steps/${second!.id}`).set('Cookie', staffCookie).expect(200);
    expect((afterRemove.body as TaskDetail).steps.map((s) => [s.position, s.title])).toEqual([[1, 'Loosen nuts']]);

    // drafts can be deleted
    await http().delete(base).set('Cookie', staffCookie).expect(204);
    await http().get(base).set('Cookie', staffCookie).expect(404);
  });

  it('filters the staff list by status', async () => {
    const task = await createTask('Archived one');
    await http().post(`/api/tasks/${task.id}/archive`).set('Cookie', staffCookie).expect(200);
    const res = await http().get('/api/tasks?status=archived').set('Cookie', staffCookie).expect(200);
    const list = res.body as TaskSummary[];
    expect(list.length).toBeGreaterThan(0);
    expect(list.every((t) => t.status === 'archived')).toBe(true);
    await http().get('/api/tasks?status=bogus').set('Cookie', staffCookie).expect(400);
  });
});
