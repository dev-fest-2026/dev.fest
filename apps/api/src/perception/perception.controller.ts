import '../auth/auth.types.js';
import {
  Body,
  Controller,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import {
  observeStepSchema,
  type ObservationResult,
  type ObserveStepInput,
  type PublicUser,
} from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import { Roles } from '../auth/roles.decorator.js';
import { PerceptionService } from './perception.service.js';

@Controller('attempts')
export class PerceptionController {
  constructor(private readonly perception: PerceptionService) {}

  /** Advisory: what the live frame shows for the current step. Never approves or advances. */
  @Roles('intern')
  @Post(':id/observe')
  @HttpCode(200)
  observe(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: observeStepSchema }) body: ObserveStepInput,
    @CurrentUser() user: PublicUser,
  ): Promise<ObservationResult> {
    return this.perception.observe(id, body, user);
  }
}
