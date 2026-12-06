import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { buildDataSourceOptions } from './database.options.js';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => ({
        ...buildDataSourceOptions(),
        // Apply pending migrations on boot when enabled (used in Docker).
        migrationsRun: process.env.DATABASE_MIGRATIONS_RUN === 'true',
      }),
    }),
  ],
})
export class DatabaseModule {}
