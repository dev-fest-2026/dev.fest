import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttemptsModule } from '../attempts/attempts.module.js';
import { MediaAsset } from '../media/media-asset.entity.js';
import { MediaModule } from '../media/media.module.js';
import { VerificationModule } from '../verification/verification.module.js';
import { PerceptionController } from './perception.controller.js';
import { PerceptionService } from './perception.service.js';

/** Live visual perception for the heartbeat (advisory; verification owns approval). */
@Module({
  imports: [TypeOrmModule.forFeature([MediaAsset]), AttemptsModule, MediaModule, VerificationModule],
  controllers: [PerceptionController],
  providers: [PerceptionService],
})
export class PerceptionModule {}
