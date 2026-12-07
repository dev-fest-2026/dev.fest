import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { AuthModule } from './auth/auth.module.js';
import { validateEnv } from './config/env.validation.js';
import { DatabaseModule } from './database/database.module.js';
import { HealthController } from './health/health.controller.js';
import { MediaModule } from './media/media.module.js';
import { AttemptsModule } from './attempts/attempts.module.js';
import { TasksModule } from './tasks/tasks.module.js';
import { GeminiModule } from './gemini/gemini.module.js';
import { IngestionModule } from './ingestion/ingestion.module.js';
import { PerceptionModule } from './perception/perception.module.js';
import { VerificationModule } from './verification/verification.module.js';
import { MediaStorageModule } from './storage/media-storage.module.js';

const nodeEnv = process.env.NODE_ENV ?? 'development';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // First file wins; real env vars (Docker) override all files.
      envFilePath: [`.env.${nodeEnv}.local`, `.env.${nodeEnv}`, '.env'],
      validate: validateEnv,
    }),
    DatabaseModule,
    MediaStorageModule,
    AuthModule,
    MediaModule,
    TasksModule,
    AttemptsModule,
    GeminiModule,
    IngestionModule,
    VerificationModule,
    PerceptionModule,
  ],
  controllers: [AppController, HealthController],
  providers: [AppService],
})
export class AppModule {}
