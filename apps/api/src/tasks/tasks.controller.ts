import '../auth/auth.types.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  attachMediaSchema,
  publishTaskSchema,
  createStepSchema,
  createTaskSchema,
  listTasksQuerySchema,
  reorderStepsSchema,
  updateStepSchema,
  updateTaskSchema,
  type AttachMediaInput,
  type PublishTaskInput,
  type CreateStepInput,
  type CreateTaskInput,
  type ListTasksQuery,
  type PublicUser,
  type ReorderStepsInput,
  type TaskDetail,
  type TaskSummary,
  type UpdateStepInput,
  type UpdateTaskInput,
} from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import { Roles } from '../auth/roles.decorator.js';
import { isStaff } from '../media/media.service.js';
import type { Task } from './task.entity.js';
import { toTaskDetail, toTaskSummary } from './tasks.mapper.js';
import { TasksService } from './tasks.service.js';

const uuid = new ParseUUIDPipe();

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  private detail(user: PublicUser, task: Task): TaskDetail {
    return toTaskDetail(task, isStaff(user));
  }

  /** Staff: every task (filter by ?status=). Interns: published only. */
  @Get()
  async list(
    @Query({ schema: listTasksQuerySchema }) query: ListTasksQuery,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskSummary[]> {
    const tasks = await this.tasks.list(user, query.status);
    return tasks.map(({ task, stepCount }) => toTaskSummary(task, stepCount));
  }

  @Get(':id')
  async get(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.get(id, user));
  }

  @Roles('admin', 'instructor')
  @Post()
  async create(
    @Body({ schema: createTaskSchema }) body: CreateTaskInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.create(body, user));
  }

  @Roles('admin', 'instructor')
  @Patch(':id')
  async update(
    @Param('id', uuid) id: string,
    @Body({ schema: updateTaskSchema }) body: UpdateTaskInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.update(id, body, user));
  }

  @Roles('admin', 'instructor')
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser): Promise<void> {
    await this.tasks.remove(id, user);
  }

  @Roles('admin', 'instructor')
  @Post(':id/publish')
  @HttpCode(HttpStatus.OK)
  async publish(
    @Param('id', uuid) id: string,
    // Validated only: a request without the confirmation is a 400.
    @Body({ schema: publishTaskSchema }) _body: PublishTaskInput,
    @CurrentUser() user: PublicUser,
  ) {
    return this.detail(user, await this.tasks.publish(id, user));
  }

  @Roles('admin', 'instructor')
  @Post(':id/draft')
  @HttpCode(HttpStatus.OK)
  async toDraft(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser) {
    return this.detail(user, await this.tasks.toDraft(id, user));
  }

  @Roles('admin', 'instructor')
  @Post(':id/archive')
  @HttpCode(HttpStatus.OK)
  async archive(@Param('id', uuid) id: string, @CurrentUser() user: PublicUser) {
    return this.detail(user, await this.tasks.archive(id, user));
  }

  // ---- steps ----

  @Roles('admin', 'instructor')
  @Post(':id/steps')
  async addStep(
    @Param('id', uuid) id: string,
    @Body({ schema: createStepSchema }) body: CreateStepInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.addStep(id, body, user));
  }

  @Roles('admin', 'instructor')
  @Put(':id/steps/order')
  async reorder(
    @Param('id', uuid) id: string,
    @Body({ schema: reorderStepsSchema }) body: ReorderStepsInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.reorderSteps(id, body.stepIds, user));
  }

  @Roles('admin', 'instructor')
  @Patch(':id/steps/:stepId')
  async updateStep(
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
    @Body({ schema: updateStepSchema }) body: UpdateStepInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.updateStep(id, stepId, body, user));
  }

  @Roles('admin', 'instructor')
  @Delete(':id/steps/:stepId')
  async removeStep(
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.removeStep(id, stepId, user));
  }

  @Roles('admin', 'instructor')
  @Post(':id/steps/:stepId/media')
  async attachMedia(
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
    @Body({ schema: attachMediaSchema }) body: AttachMediaInput,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.attachMedia(id, stepId, body.mediaId, user));
  }

  @Roles('admin', 'instructor')
  @Delete(':id/steps/:stepId/media/:mediaId')
  async detachMedia(
    @Param('id', uuid) id: string,
    @Param('stepId', uuid) stepId: string,
    @Param('mediaId', uuid) mediaId: string,
    @CurrentUser() user: PublicUser,
  ): Promise<TaskDetail> {
    return this.detail(user, await this.tasks.detachMedia(id, stepId, mediaId, user));
  }
}
