import './auth.types.js';
import type { PublicUser } from '@guidelens/shared';
import { Injectable } from '@nestjs/common';
import {
  AuthenticationRegistry,
  SessionCookieProvider,
  type SessionRecord,
} from '@nestjs/authentication';

/** Authenticates requests by the httpOnly session cookie set at login. */
@Injectable()
export class SessionAuth extends SessionCookieProvider<PublicUser> {
  constructor(registry: AuthenticationRegistry) {
    super();
    registry.registerProvider(this);
  }

  protected validate(session: SessionRecord): PublicUser | null {
    // The store joins the user in the same query as the session.
    return session.extra?.user ?? null;
  }
}
