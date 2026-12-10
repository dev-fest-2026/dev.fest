import type { VerificationCriterion } from '@guidelens/shared';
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
import { Task } from './task.entity.js';
import { StepMedia } from './step-media.entity.js';

/** One step of a task, shown to the intern in `position` order (1, 2, 3…). */
@Entity({ name: 'task_steps' })
@Index(['taskId', 'position'])
export class TaskStep {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'task_id', type: 'uuid' })
  taskId: string;

  @ManyToOne(() => Task, (task) => task.steps, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task?: Relation<Task>;

  @Column({ type: 'int' })
  position: number;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'text' })
  instruction: string;

  /** What "done" looks like — used by the reviewer now and the AI check later. */
  @Column({ name: 'expected_result', type: 'text', nullable: true })
  expectedResult: string | null;

  // ---- knowledge (docs/ARCHITECTURE.md §7.2), filled by ingestion or the editor ----

  @Column({ name: 'required_objects', type: 'jsonb', default: () => "'[]'" })
  requiredObjects: string[];

  @Column({ name: 'required_tools', type: 'jsonb', default: () => "'[]'" })
  requiredTools: string[];

  @Column({ name: 'verification_criteria', type: 'jsonb', default: () => "'[]'" })
  verificationCriteria: VerificationCriterion[];

  @Column({ name: 'manual_checks', type: 'jsonb', default: () => "'[]'" })
  manualChecks: string[];

  @Column({ name: 'common_mistakes', type: 'jsonb', default: () => "'[]'" })
  commonMistakes: string[];

  /** 1-based page of the source manual. */
  @Column({ name: 'reference_page', type: 'int', nullable: true })
  referencePage: number | null;

  /** Step ids of the same task that must be done first. */
  @Column({ name: 'depends_on', type: 'jsonb', default: () => "'[]'" })
  dependsOn: string[];

  @OneToMany(() => StepMedia, (link) => link.step)
  media?: Relation<StepMedia[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
