import { TASK_STATUSES, type IngestionState, type TaskStatus } from '@guidelens/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  type Relation,
} from 'typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { User } from '../users/user.entity.js';
import { TaskStep } from './task-step.entity.js';

/** A guided procedure, e.g. "Remove and refit a car wheel". */
@Entity({ name: 'tasks' })
export class Task {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text', default: '' })
  description: string;

  @Index()
  @Column({ type: 'enum', enum: TASK_STATUSES, enumName: 'task_status', default: 'draft' })
  status: TaskStatus;

  @Column({ name: 'created_by', type: 'uuid' })
  createdById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  createdBy?: Relation<User>;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** The PDF manual the steps were generated from. A used manual can't be deleted. */
  @Column({ name: 'source_media_id', type: 'uuid', nullable: true })
  sourceMediaId: string | null;

  @ManyToOne(() => MediaAsset, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'source_media_id' })
  sourceMedia?: Relation<MediaAsset> | null;

  /** Last manual → workflow generation (status, error, provenance). null = never generated. */
  @Column({ type: 'jsonb', nullable: true })
  ingestion: IngestionState | null;

  @OneToMany(() => TaskStep, (step) => step.task)
  steps?: Relation<TaskStep[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
