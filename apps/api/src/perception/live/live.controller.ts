import '../../auth/auth.types.js';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  liveEventSchema,
  liveReportInputSchema,
  type LiveEvent,
  type LiveContext,
  type LiveReportInput,
  type LiveSession,
  type ObservationResult,
  type PublicUser,
} from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import { Roles } from '../../auth/roles.decorator.js';
import { LiveService } from './live.service.js';

/** EXPERIMENT: Gemini Live observer (advisory, like /observe). Never approves or advances. */
@Controller('attempts')
export class LiveController {
  constructor(private readonly live: LiveService) {}

  /** Ephemeral token for one Live session with the config locked by the API. */
  @Roles('intern')
  @Post(':id/live/session')
  @HttpCode(200)
  session(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: PublicUser): Promise<LiveSession> {
    return this.live.session(id, user);
  }

  /** The current step as text, for a running session. */
  @Roles('intern')
  @Get(':id/live/context')
  context(@Param('id', new ParseUUIDPipe()) id: string, @CurrentUser() user: PublicUser): Promise<LiveContext> {
    return this.live.context(id, user);
  }

  /** Observer events from the browser, only written to the log. */
  @Roles('intern')
  @Post(':id/live/event')
  @HttpCode(204)
  event(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: liveEventSchema }) body: LiveEvent,
    @CurrentUser() user: PublicUser,
  ): Promise<void> {
    return this.live.event(id, body, user);
  }

  /** A Live report → validated, guarded, decide() → the same ObservationResult as /observe. */
  @Roles('intern')
  @Post(':id/live/report')
  @HttpCode(200)
  report(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body({ schema: liveReportInputSchema }) body: LiveReportInput,
    @CurrentUser() user: PublicUser,
  ): Promise<ObservationResult> {
    return this.live.report(id, body, user);
  }
}
