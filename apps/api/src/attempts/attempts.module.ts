import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { Task } from '../tasks/task.entity.js';
import { Attempt } from './attempt.entity.js';
import { AttemptsController } from './attempts.controller.js';
import { AttemptsService } from './attempts.service.js';
import { StepSubmission } from './step-submission.entity.js';
import { TaskVersion } from '../tasks/task-version.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([Attempt, StepSubmission, Task, TaskVersion, StepMedia, MediaAsset])],
  controllers: [AttemptsController],
  providers: [AttemptsService],
  exports: [AttemptsService],
})
export class AttemptsModule {}
