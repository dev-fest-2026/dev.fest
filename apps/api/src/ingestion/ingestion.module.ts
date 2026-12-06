import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Attempt } from '../attempts/attempt.entity.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { MediaModule } from '../media/media.module.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { Task } from '../tasks/task.entity.js';
import { TasksModule } from '../tasks/tasks.module.js';
import { IngestionController } from './ingestion.controller.js';
import { IngestionService } from './ingestion.service.js';

/** Knowledge ingestion: PDF manual → draft workflow (Gemini). Video ingestion is phase 2. */
@Module({
  imports: [TypeOrmModule.forFeature([Task, TaskStep, MediaAsset, Attempt]), MediaModule, TasksModule],
  controllers: [IngestionController],
  providers: [IngestionService],
})
export class IngestionModule {}
