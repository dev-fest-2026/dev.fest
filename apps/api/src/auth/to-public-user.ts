import type { PublicUser } from '@guidelens/shared';
import type { User } from '../users/user.entity.js';

export function toPublicUser(user: User): PublicUser {
  return { id: user.id, email: user.email, fullName: user.fullName, role: user.role };
}
