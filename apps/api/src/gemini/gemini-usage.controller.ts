import { Controller, Get } from '@nestjs/common';
import type { AiUsage } from '@guidelens/shared';
import { GeminiService } from './gemini.service.js';

/** How much of the Gemini request budget this API process has used (signed-in users). */
@Controller('ai')
export class GeminiUsageController {
  constructor(private readonly gemini: GeminiService) {}

  @Get('usage')
  usage(): AiUsage {
    return this.gemini.usage();
  }
}
