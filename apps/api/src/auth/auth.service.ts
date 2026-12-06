import type { PublicUser } from '@guidelens/shared';
import { Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity.js';
import { toPublicUser } from './to-public-user.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly passwordHasher: PasswordHasher,
  ) {}

  /** The user, or null for a wrong email or password (same timing either way). */
  async verifyCredentials(email: string, password: string): Promise<PublicUser | null> {
    const user = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
    const valid = await this.passwordHasher.verify(password, user?.passwordHash ?? undefined);
    return valid && user ? toPublicUser(user) : null;
  }
}
