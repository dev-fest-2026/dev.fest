import './auth.types.js';
import { Injectable } from '@nestjs/common';
import {
  AuthenticationStorage,
  type SessionRecord,
  type SessionStore,
} from '@nestjs/authentication';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Repository } from 'typeorm';
import { toPublicUser } from './to-public-user.js';
import { UserSession } from './user-session.entity.js';

/** Keeps login sessions in Postgres (`user_sessions`) so they survive restarts and scale out. */
@Injectable()
export class TypeOrmSessionStore implements SessionStore {
  constructor(
    @InjectRepository(UserSession) private readonly sessions: Repository<UserSession>,
    storage: AuthenticationStorage,
  ) {
    storage.registerSource({ sessions: this });
  }

  async getSession(id: string): Promise<SessionRecord | undefined> {
    // One query: the session and its user, handed to SessionAuth via `extra`.
    const row = await this.sessions.findOne({ where: { id }, relations: { user: true } });
    if (!row) return undefined;
    const record = this.toRecord(row);
    if (row.user) record.extra = { user: toPublicUser(row.user) };
    return record;
  }

  async createSession(record: SessionRecord): Promise<void> {
    await this.sessions.delete({ expiresAt: LessThan(new Date()) });
    const row = new UserSession();
    row.id = record.id;
    row.userId = record.userId;
    row.createdAt = record.createdAt;
    row.expiresAt = record.expiresAt;
    row.lastActiveAt = record.lastActiveAt;
    row.mfa = record.mfa ?? null;
    row.metadata = record.metadata ?? null;
    await this.sessions.save(row);
  }

  async touchSession(id: string, lastActiveAt: Date): Promise<void> {
    // Conditional single write: never resurrects a deleted session, only moves forward.
    await this.sessions
      .createQueryBuilder()
      .update()
      .set({ lastActiveAt })
      .where('id = :id AND last_active_at < :lastActiveAt', { id, lastActiveAt })
      .execute();
  }

  async deleteSession(id: string): Promise<boolean> {
    const result = await this.sessions.delete({ id });
    return (result.affected ?? 0) > 0;
  }

  async listUserSessions(userId: string): Promise<SessionRecord[]> {
    const rows = await this.sessions.find({ where: { userId } });
    return rows.map((row) => this.toRecord(row));
  }

  async deleteUserSessions(userId: string): Promise<void> {
    await this.sessions.delete({ userId });
  }

  private toRecord(row: UserSession): SessionRecord {
    const record: SessionRecord = {
      id: row.id,
      userId: row.userId,
      createdAt: row.createdAt,
      expiresAt: row.expiresAt,
      lastActiveAt: row.lastActiveAt,
    };
    // Optional fields must be absent, never null.
    if (row.mfa != null) record.mfa = row.mfa as SessionRecord['mfa'];
    if (row.metadata != null) record.metadata = row.metadata;
    return record;
  }
}
