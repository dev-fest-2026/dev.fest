import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { StepMedia } from './step-media.entity.js';
import { TaskStep } from './task-step.entity.js';
import { Task } from './task.entity.js';
import { TasksController } from './tasks.controller.js';
import { TasksService } from './tasks.service.js';
import { TaskVersion } from './task-version.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Task, TaskStep, TaskVersion, StepMedia, MediaAsset])],
  controllers: [TasksController],
  providers: [TasksService],
  exports: [TasksService],
})
export class TasksModule {}
