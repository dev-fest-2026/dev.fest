import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StepSubmission } from '../attempts/step-submission.entity.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { Task } from '../tasks/task.entity.js';
import { MediaAsset } from './media-asset.entity.js';
import { MediaProbeService } from './media-probe.service.js';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { TaskVersion } from '../tasks/task-version.entity.js';

@Module({
  imports: [TypeOrmModule.forFeature([MediaAsset, StepMedia, StepSubmission, Task, TaskVersion])],
  controllers: [MediaController],
  providers: [MediaService, MediaProbeService],
  exports: [MediaService],
})
export class MediaModule {}
