import { Global, Module } from '@nestjs/common';
import { GeminiService } from './gemini.service.js';

/** Global: ingestion now, verification and guidance later, all share one gateway. */
@Global()
@Module({
  providers: [GeminiService],
  exports: [GeminiService],
})
export class GeminiModule {}
