import type { UserRole } from '@guidelens/shared';
import { applyDecorators, SetMetadata, UseGuards } from '@nestjs/common';
import { RolesGuard, ROLES_KEY } from './roles.guard.js';

/** Only these roles may call the route (or every route of the controller). */
export const Roles = (...roles: UserRole[]) =>
  applyDecorators(SetMetadata(ROLES_KEY, roles), UseGuards(RolesGuard));
