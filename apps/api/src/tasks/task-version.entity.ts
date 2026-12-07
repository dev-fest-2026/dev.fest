import type { TaskStep as TaskStepDto } from '@guidelens/shared';
import { Column, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique, type Relation } from 'typeorm';
import { User } from '../users/user.entity.js';
import { Task } from './task.entity.js';

/** A step as it was published. Media are stored by id and loaded when read. */
export type SnapshotStep = Omit<TaskStepDto, 'media'> & { mediaIds: string[] };

/**
 * An immutable copy of a task's steps, made every time it is published (v1, v2, …).
 * Attempts are pinned to one, so editing the task never changes a run in progress
 * (docs/ARCHITECTURE.md §8.1). Never updated after insert.
 */
@Entity({ name: 'task_versions' })
@Unique(['taskId', 'version'])
export class TaskVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'task_id', type: 'uuid' })
  taskId: string;

  @ManyToOne(() => Task, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task?: Relation<Task>;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', default: '' })
  description: string;

  /** In order of position. */
  @Column({ type: 'jsonb' })
  steps: SnapshotStep[];

  @Column({ name: 'published_by', type: 'uuid', nullable: true })
  publishedById: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'published_by' })
  publishedBy?: Relation<User> | null;

  @Column({ name: 'published_at', type: 'timestamptz', default: () => 'now()' })
  publishedAt: Date;
}
