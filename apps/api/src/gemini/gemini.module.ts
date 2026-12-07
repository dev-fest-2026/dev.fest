import { Global, Module } from '@nestjs/common';
import { GeminiUsageController } from './gemini-usage.controller.js';
import { GeminiService } from './gemini.service.js';

/** Global: ingestion now, verification and guidance later, all share one gateway. */
@Global()
@Module({
  controllers: [GeminiUsageController],
  providers: [GeminiService],
  exports: [GeminiService],
})
export class GeminiModule {}
