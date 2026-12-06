import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import { ENTITIES } from './entities.js';

/**
 * Single source of truth for the DB connection. Used by the Nest app
 * (TypeOrmModule) and by the TypeORM CLI (data-source.ts) for migrations.
 * Schema changes go through migrations only — `synchronize` stays off.
 */
export function buildDataSourceOptions(
  env: NodeJS.ProcessEnv = process.env,
): DataSourceOptions {
  return {
    type: 'postgres',
    uuidExtension: 'pgcrypto', // gen_random_uuid(), built into Postgres 13+
    host: env.DATABASE_HOST,
    port: Number(env.DATABASE_PORT ?? 5432),
    username: env.DATABASE_USER,
    password: env.DATABASE_PASSWORD,
    database: env.DATABASE_NAME,
    ssl: env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
    entities: ENTITIES,
    migrations: [join(import.meta.dirname, 'migrations', '*.js')],
    migrationsTableName: 'migrations',
    synchronize: false,
    logging: env.DATABASE_LOGGING === 'true',
  };
}
