import '../auth/auth.types.js';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Res } from '@nestjs/common';
import {
  listAttemptsQuerySchema,
  startAttemptSchema,
  submitStepSchema,
  type Attempt,
  type ListAttemptsQuery,
  type PublicUser,
  type StartAttemptInput,
  type StepContext,
  type SubmitStepInput,
} from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import type { Response } from 'express';
import { Roles } from '../auth/roles.decorator.js';
import { toAttemptDto } from './attempts.mapper.js';
import { AttemptsService } from './attempts.service.js';

const uuid = new ParseUUIDPipe();

@Controller('attempts')
export class AttemptsController {
  constructor(private readonly attempts: AttemptsService) {}

  /** Starts a published task, or resumes the attempt in progress (200 instead of 201). */
  @Roles('intern')
  @Post()
  async start(
    @Body({ schema: startAttemptSchema }) body: StartAttemptInput,
    @CurrentUser() user: PublicUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Attempt> {
    const { attempt, created } = await this.attempts.start(body.taskId, user);
    res.status(created ? 201 : 200);
    return toAttemptDto(attempt);
  }

  /** The signed-in user's own attempts, newest first. */
  @Get()
  async listMine(
    @Query({ schema: listAttemptsQuerySchema }) query: ListAttemptsQuery,
    @CurrentUser() user: PublicUser,
  ): Promise<Attempt[]> {
    return (await this.attempts.listMine(user, query.taskId)).map(toAttemptDto);
  }

  @Get(':id')
  async get(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser): Promise<Attempt> {
    return toAttemptDto(await this.attempts.get(id, user));
  }

  /** The current step's guidance/verification context. The intern, or staff. */
  @Get(':id/context')
  async context(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser): Promise<StepContext> {
    return this.attempts.context(id, user);
  }

  @Roles('intern')
  @Post(':id/steps/:stepId/submission')
  async submit(
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
    @Body({ schema: submitStepSchema }) body: SubmitStepInput,
    @CurrentUser() user: PublicUser,
  ): Promise<Attempt> {
    return toAttemptDto(await this.attempts.submit(id, stepId, body.mediaId, user));
  }
}
