import { SUBMISSION_STATUSES, type SubmissionStatus } from '@guidelens/shared';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  type Relation,
} from 'typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { TaskStep } from '../tasks/task-step.entity.js';
import { User } from '../users/user.entity.js';
import { Attempt } from './attempt.entity.js';

/** The intern's photo/video proof for one step, and the supervisor's verdict on it. */
@Entity({ name: 'step_submissions' })
export class StepSubmission {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'attempt_id', type: 'uuid' })
  attemptId: string;

  @ManyToOne(() => Attempt, (a) => a.submissions, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'attempt_id' })
  attempt?: Relation<Attempt>;

  @Column({ name: 'step_id', type: 'uuid' })
  stepId: string;

  @ManyToOne(() => TaskStep, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'step_id' })
  step?: Relation<TaskStep>;

  @Column({ name: 'media_id', type: 'uuid' })
  mediaId: string;

  @ManyToOne(() => MediaAsset, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'media_id' })
  media?: Relation<MediaAsset>;

  /** The review queue filters on this. */
  @Index()
  @Column({ type: 'enum', enum: SUBMISSION_STATUSES, enumName: 'submission_status', default: 'pending' })
  status: SubmissionStatus;

  @Column({ name: 'reviewer_id', type: 'uuid', nullable: true })
  reviewerId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'reviewer_id' })
  reviewer?: Relation<User> | null;

  @Column({ name: 'reviewer_note', type: 'text', nullable: true })
  reviewerNote: string | null;

  @Column({ name: 'reviewed_at', type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  /** Reserved for the later AI check (Gemini): verdict per criterion. Unused in the MVP. */
  @Column({ name: 'ai_result', type: 'jsonb', nullable: true })
  aiResult: Record<string, unknown> | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
