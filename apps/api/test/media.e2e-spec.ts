import type { INestApplication } from '@nestjs/common';
import type { MediaAsset, MediaRejected } from '@guidelens/shared';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { createTestApp, ensureUsers, login } from './support/app.js';
import { makePng } from './support/png.js';

const staff = { email: 'media-staff@guidelens.local', fullName: 'Media Staff', role: 'instructor' as const };
const intern = { email: 'media-intern@guidelens.local', fullName: 'Media Intern', role: 'intern' as const };

describe('Media uploads (e2e)', () => {
  let app: INestApplication<App>;
  let staffCookie: string;
  let internCookie: string;

  beforeAll(async () => {
    app = await createTestApp();
    await ensureUsers(app, [staff, intern]);
    staffCookie = await login(app, staff.email);
    internCookie = await login(app, intern.email);
  });

  afterAll(async () => {
    await app.close();
  });

  const upload = (cookie: string, body: Buffer, filename: string) =>
    request(app.getHttpServer())
      .post('/api/media')
      .set('Cookie', cookie)
      .attach('file', body, { filename, contentType: 'application/octet-stream' });

  it('accepts a valid photo, records its facts and checks, and streams it back', async () => {
    const png = makePng(640, 480);
    const res = await upload(staffCookie, png, 'wheel.png').expect(201);
    const asset = res.body as MediaAsset;

    expect(asset).toMatchObject({
      kind: 'image',
      status: 'ready',
      contentType: 'image/png', // detected from the bytes, not the client's octet-stream
      width: 640,
      height: 480,
      sizeBytes: png.length,
      originalFilename: 'wheel.png',
      contentPath: `/api/media/${asset.id}/content`,
    });
    expect(asset.checkResults.every((c) => c.passed)).toBe(true);
    expect(asset.checkResults.map((c) => c.id)).toEqual([
      'file-type',
      'max-size',
      'readable',
      'min-resolution',
    ]);

    const file = await request(app.getHttpServer())
      .get(asset.contentPath)
      .set('Cookie', staffCookie)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200)
      .expect('Content-Type', 'image/png');
    expect(Buffer.compare(file.body as Buffer, png)).toBe(0);

    await request(app.getHttpServer())
      .get(asset.contentPath)
      .set('Cookie', staffCookie)
      .set('Range', 'bytes=0-7')
      .expect(206);
  });

  it('rejects a picture that is too small with 422, lists the checks and stores nothing', async () => {
    const res = await upload(staffCookie, makePng(160, 120), 'tiny.png').expect(422);
    const body = res.body as MediaRejected;
    expect(body.checks.find((c) => c.id === 'min-resolution')).toMatchObject({ passed: false });
    expect(body.checks.find((c) => c.id === 'file-type')).toMatchObject({ passed: true });
  });

  it('refuses a file whose bytes are not an allowed type with 415, whatever its name', async () => {
    await upload(staffCookie, Buffer.from('definitely not a picture'), 'fake.png').expect(415);
  });

  it('asks for the file field when it is missing', async () => {
    await request(app.getHttpServer()).post('/api/media').set('Cookie', staffCookie).expect(400);
  });

  it('requires a session', async () => {
    await request(app.getHttpServer())
      .post('/api/media')
      .attach('file', makePng(640, 480), 'x.png')
      .expect(401);
  });

  it("hides another user's unattached upload from an intern, but lets the owner see and delete it", async () => {
    const res = await upload(staffCookie, makePng(640, 480), 'private.png').expect(201);
    const id = (res.body as MediaAsset).id;

    await request(app.getHttpServer()).get(`/api/media/${id}`).set('Cookie', internCookie).expect(404);
    await request(app.getHttpServer()).get(`/api/media/${id}/content`).set('Cookie', internCookie).expect(404);

    await request(app.getHttpServer()).delete(`/api/media/${id}`).set('Cookie', staffCookie).expect(204);
    await request(app.getHttpServer()).get(`/api/media/${id}`).set('Cookie', staffCookie).expect(404);
  });
});
