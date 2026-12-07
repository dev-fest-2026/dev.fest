import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttemptsModule } from '../attempts/attempts.module.js';
import { StepSubmission } from '../attempts/step-submission.entity.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { MediaModule } from '../media/media.module.js';
import { VerificationController } from './verification.controller.js';
import { VerificationService } from './verification.service.js';

/** Formal step verification (Gemini judge + rule engine). Owns approval and progression. */
@Module({
  imports: [
    TypeOrmModule.forFeature([StepSubmission, MediaAsset]),
    AttemptsModule,
    MediaModule,
  ],
  controllers: [VerificationController],
  providers: [VerificationService],
  exports: [VerificationService],
})
export class VerificationModule {}
