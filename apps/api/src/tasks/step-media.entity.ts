import { Column, Entity, JoinColumn, ManyToOne, PrimaryColumn, type Relation } from 'typeorm';
import { MediaAsset } from '../media/media-asset.entity.js';
import { TaskStep } from './task-step.entity.js';

/** Reference images/videos attached to a step by the instructor. */
@Entity({ name: 'step_media' })
export class StepMedia {
  @PrimaryColumn({ name: 'step_id', type: 'uuid' })
  stepId: string;

  @PrimaryColumn({ name: 'media_id', type: 'uuid' })
  mediaId: string;

  @ManyToOne(() => TaskStep, (step) => step.media, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'step_id' })
  step?: Relation<TaskStep>;

  @ManyToOne(() => MediaAsset, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'media_id' })
  media?: Relation<MediaAsset>;

  @Column({ type: 'int', default: 0 })
  position: number;
}
