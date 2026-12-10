import { Module } from '@nestjs/common';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/user.entity.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { SessionAuth } from './session-auth.provider.js';
import { TypeOrmSessionStore } from './typeorm-session.store.js';
import { UserSession } from './user-session.entity.js';

@Module({
  imports: [
    // Registers a global guard: every route needs a signed-in user unless marked @Public().
    AuthenticationModule.forRootAsync({
      useFactory: () => ({
        session: {
          absoluteTtl: (process.env.SESSION_ABSOLUTE_TTL ?? '7d') as Duration,
          idleTtl: (process.env.SESSION_IDLE_TTL ?? '1d') as Duration,
          // Firebase Hosting forwards only a cookie named __session to Cloud Run (deploy/README.md).
          cookieName: process.env.SESSION_COOKIE_NAME || undefined,
          cookie: {
            // Browsers accept Secure cookies on http://localhost. Set false only for plain HTTP on another host.
            secure: process.env.SESSION_COOKIE_SECURE !== 'false',
          },
          // The web app runs on another origin (port) than the API.
          trustedOrigins: (process.env.CORS_ORIGIN ?? '')
            .split(',')
            .map((o) => o.trim())
            .filter(Boolean),
          metadata: (req) => ({ userAgent: req.headers['user-agent'] ?? null }),
        },
      }),
    }),
    TypeOrmModule.forFeature([User, UserSession]),
  ],
  controllers: [AuthController],
  providers: [AuthService, SessionAuth, TypeOrmSessionStore],
})
export class AuthModule {}
