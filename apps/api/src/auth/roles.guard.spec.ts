import type { PublicUser, UserRole } from '@guidelens/shared';
import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard.js';

function contextFor(user: Partial<PublicUser> | undefined): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => ({ user }) }),
  } as unknown as ExecutionContext;
}

function guardRequiring(roles: UserRole[] | undefined) {
  const reflector = { getAllAndOverride: vi.fn().mockReturnValue(roles) } as unknown as Reflector;
  return new RolesGuard(reflector);
}

describe('RolesGuard', () => {
  it('lets anyone through when the route names no roles', () => {
    expect(guardRequiring(undefined).canActivate(contextFor(undefined))).toBe(true);
  });

  it('allows a user whose role is listed', () => {
    expect(guardRequiring(['admin', 'instructor']).canActivate(contextFor({ role: 'instructor' }))).toBe(true);
  });

  it('forbids a user whose role is not listed', () => {
    expect(() => guardRequiring(['admin']).canActivate(contextFor({ role: 'intern' }))).toThrow(
      ForbiddenException,
    );
  });

  it('answers unauthorized when there is no user', () => {
    expect(() => guardRequiring(['admin']).canActivate(contextFor(undefined))).toThrow(
      UnauthorizedException,
    );
  });
});
