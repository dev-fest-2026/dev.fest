import { INestApplication, StandardSchemaValidationPipe, type Type } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { UserRole } from '@guidelens/shared';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { AppModule } from '../../src/app.module.js';
import { User } from '../../src/users/user.entity.js';

export const PASSWORD = 'e2e-password-1';

/** Boots the whole app like main.ts does (prefix + validation), on the test DB and in-memory storage. */
export async function createTestApp(
  extraControllers: Type[] = [],
  /** e.g. replace the Gemini gateway with a stub. */
  configure: (builder: TestingModuleBuilder) => TestingModuleBuilder = (b) => b,
): Promise<INestApplication<App>> {
  const moduleRef = await configure(
    Test.createTestingModule({
      imports: [AppModule],
      controllers: extraControllers,
    }),
  ).compile();
  const app = moduleRef.createNestApplication<INestApplication<App>>();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new StandardSchemaValidationPipe());
  await app.init();
  return app;
}

/** Creates (or refreshes) users with PASSWORD. */
export async function ensureUsers(
  app: INestApplication<App>,
  users: Array<{ email: string; fullName: string; role: UserRole }>,
) {
  const passwordHash = await new PasswordHasher().hash(PASSWORD);
  await app
    .get(DataSource)
    .getRepository(User)
    .upsert(
      users.map((u) => ({ ...u, passwordHash })),
      ['email'],
    );
}

/** Logs in and returns the `Cookie` header value to send back. */
export async function login(app: INestApplication<App>, email: string): Promise<string> {
  const res = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email, password: PASSWORD })
    .expect(200);
  const setCookie = res.headers['set-cookie'] as unknown as string[];
  return setCookie[0]!.split(';')[0]!;
}
