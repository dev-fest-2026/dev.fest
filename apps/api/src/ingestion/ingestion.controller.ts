import '../auth/auth.types.js';
import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  generateWorkflowSchema,
  type GenerateWorkflowInput,
  type IngestionState,
  type PublicUser,
  type TaskDetail,
} from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import { Roles } from '../auth/roles.decorator.js';
import { toTaskDetail } from '../tasks/tasks.mapper.js';
import { TasksService } from '../tasks/tasks.service.js';
import { IngestionService } from './ingestion.service.js';

const uuid = new ParseUUIDPipe();

@Controller('tasks')
export class IngestionController {
  constructor(
    private readonly ingestion: IngestionService,
    private readonly tasks: TasksService,
  ) {}

  /**
   * Generates the draft steps of a task from an uploaded PDF manual. Waits for the result
   * (up to ~3 min) and answers with the updated task; the status is also saved, so
   * `GET :id/ingestion` can be polled meanwhile. 409 if the task has steps and
   * `replaceSteps` is not set, or if a generation is already running.
   */
  @Roles('admin', 'instructor')
  @Post(':id/generate')
  @HttpCode(HttpStatus.OK)
  async generate(
    @Param('id', uuid) id: string,
    @Body({ schema: generateWorkflowSchema }) body: GenerateWorkflowInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    await this.ingestion.generate(id, body, user);
    return toTaskDetail(await this.tasks.get(id, user), true);
  }

  @Roles('admin', 'instructor')
  @Get(':id/ingestion')
  async state(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser): Promise<IngestionState> {
    return this.ingestion.state(id, user);
  }
}
