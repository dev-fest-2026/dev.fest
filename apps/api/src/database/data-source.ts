import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { buildDataSourceOptions } from './database.options.js';

/**
 * DataSource for the TypeORM CLI (migration:run / revert / generate).
 * The CLI runs against the compiled file in dist/, so build first.
 * Env vars come from the shell (load them with `node --env-file`).
 */
export default new DataSource(buildDataSourceOptions());
