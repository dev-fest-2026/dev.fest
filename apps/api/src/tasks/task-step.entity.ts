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

  @OneToMany(() => StepMedia, (link) => link.step)
  media?: Relation<StepMedia[]>;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
