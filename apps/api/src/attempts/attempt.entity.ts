import { ATTEMPT_STATUSES, type AttemptStatus } from '@guidelens/shared';
import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { Task } from '../tasks/task.entity.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { User } from '../users/user.entity.js';
import { StepSubmission } from './step-submission.entity.js';

/** One intern working through one task. */
@Entity({ name: 'attempts' })
@Index(['internId', 'status'])
export class Attempt {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'task_id', type: 'uuid' })
  taskId: string;

  @ManyToOne(() => Task, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'task_id' })
  task?: Relation<Task>;

  @Column({ name: 'intern_id', type: 'uuid' })
  internId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'intern_id' })
  intern?: Relation<User>;

  @Column({ type: 'enum', enum: ATTEMPT_STATUSES, enumName: 'attempt_status', default: 'in_progress' })
  status: AttemptStatus;

  @Column({ name: 'current_step_id', type: 'uuid', nullable: true })
  currentStepId: string | null;

  @ManyToOne(() => TaskStep, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'current_step_id' })
  currentStep?: Relation<TaskStep> | null;

  @OneToMany(() => StepSubmission, (s) => s.attempt)
  submissions?: Relation<StepSubmission[]>;

  @Column({ name: 'started_at', type: 'timestamptz', default: () => 'now()' })
  startedAt: Date;

  @Column({ name: 'completed_at', type: 'timestamptz', nullable: true })
  completedAt: Date | null;
}
