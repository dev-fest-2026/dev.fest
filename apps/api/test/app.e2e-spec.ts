import { Controller, Get, INestApplication, StandardSchemaValidationPipe } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from './../src/app.module.js';
import { Roles } from './../src/auth/roles.decorator.js';
import { User } from './../src/users/user.entity.js';

// Needs the test database (NODE_ENV=test → .env.test): docker compose up -d db
// Files go to the in-memory disk (STORAGE_DRIVER=memory).

/** A route only staff may call, to exercise @Roles() end to end. */
@Controller('test-only')
class StaffOnlyController {
  @Roles('admin', 'instructor')
  @Get('staff')
  staff() {
    return { ok: true };
  }
}

const PASSWORD = 'e2e-password-1';
const intern = { email: 'e2e-intern@guidelens.local', fullName: 'E2E Intern', role: 'intern' as const };
const instructor = {
  email: 'e2e-instructor@guidelens.local',
  fullName: 'E2E Instructor',
  role: 'instructor' as const,
};

describe('App (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [StaffOnlyController],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalPipes(new StandardSchemaValidationPipe());
    await app.init();

    const passwordHash = await new PasswordHasher().hash(PASSWORD);
    await app
      .get(DataSource)
      .getRepository(User)
      .upsert(
        [intern, instructor].map((u) => ({ ...u, passwordHash })),
        ['email'],
      );
  });

  afterAll(async () => {
    await app.close();
  });

  /** Logs in and returns the session cookie to send back. */
  async function login(email: string, password = PASSWORD): Promise<string> {
    const res = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email, password })
      .expect(200);
    const setCookie = res.headers['set-cookie'] as unknown as string[];
    expect(setCookie?.[0]).toMatch(/HttpOnly/i);
    return setCookie[0]!.split(';')[0]!;
  }

  it('GET /api is public', () => {
    return request(app.getHttpServer()).get('/api').expect(200).expect('Hello World!');
  });

  it('GET /api/health reports database and storage up', () => {
    return request(app.getHttpServer())
      .get('/api/health')
      .expect(200)
      .expect({ status: 'ok', database: 'up', storage: 'up' });
  });

  describe('auth', () => {
    it('rejects a malformed login body with 400', () => {
      return request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: 'not-an-email', password: 'x' })
        .expect(400);
    });

    it('rejects a wrong password with 401 and sets no cookie', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/auth/login')
        .send({ email: intern.email, password: 'wrong-password' })
        .expect(401);
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('requires a session for /auth/me', () => {
      return request(app.getHttpServer()).get('/api/auth/me').expect(401);
    });

    it('logs in, returns the user without the password hash, and ends the session on logout', async () => {
      const cookie = await login(intern.email.toUpperCase()); // email is case-insensitive

      const me = await request(app.getHttpServer())
        .get('/api/auth/me')
        .set('Cookie', cookie)
        .expect(200);
      expect(me.body).toMatchObject({ email: intern.email, role: 'intern' });
      expect(me.body).not.toHaveProperty('passwordHash');

      await request(app.getHttpServer()).post('/api/auth/logout').set('Cookie', cookie).expect(204);
      await request(app.getHttpServer()).get('/api/auth/me').set('Cookie', cookie).expect(401);
    });
  });

  describe('roles', () => {
    it('forbids an intern from a staff route', async () => {
      const cookie = await login(intern.email);
      await request(app.getHttpServer())
        .get('/api/test-only/staff')
        .set('Cookie', cookie)
        .expect(403);
    });

    it('allows an instructor on a staff route', async () => {
      const cookie = await login(instructor.email);
      await request(app.getHttpServer())
        .get('/api/test-only/staff')
        .set('Cookie', cookie)
        .expect(200)
        .expect({ ok: true });
    });

    it('answers 401, not 403, without a session', () => {
      return request(app.getHttpServer()).get('/api/test-only/staff').expect(401);
    });
  });
});
