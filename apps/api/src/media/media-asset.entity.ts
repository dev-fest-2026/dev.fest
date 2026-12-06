import {
  MEDIA_KINDS,
  MEDIA_STATUSES,
  type MediaKind,
  type MediaStatus,
} from '@guidelens/shared';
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
import { numericTransformer } from '../database/transformers.js';
import { User } from '../users/user.entity.js';

/** Result of one automatic upload check, e.g. { id: 'max-size', passed: true }. */
export interface MediaCheckResult {
  id: string;
  passed: boolean;
  message?: string;
}

/** Any uploaded image or video: instructor reference media and intern evidence alike. */
@Entity({ name: 'media_assets' })
export class MediaAsset {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column({ name: 'uploaded_by', type: 'uuid' })
  uploadedById: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'uploaded_by' })
  uploadedBy?: Relation<User>;

  @Column({ type: 'enum', enum: MEDIA_KINDS, enumName: 'media_kind' })
  kind: MediaKind;

  @Column({ type: 'enum', enum: MEDIA_STATUSES, enumName: 'media_status', default: 'pending' })
  status: MediaStatus;

  /** Detected from the file bytes, never the client's claim. */
  @Column({ name: 'content_type', type: 'varchar', length: 100 })
  contentType: string;

  @Column({ name: 'size_bytes', type: 'bigint', transformer: numericTransformer })
  sizeBytes: number;

  @Column({ name: 'storage_key', type: 'varchar', length: 512, unique: true })
  storageKey: string;

  /** Client's file name: display only, never used to build paths. */
  @Column({ name: 'original_filename', type: 'varchar', length: 255, nullable: true })
  originalFilename: string | null;

  @Column({ type: 'int', nullable: true })
  width: number | null;

  @Column({ type: 'int', nullable: true })
  height: number | null;

  @Column({
    name: 'duration_seconds',
    type: 'numeric',
    precision: 8,
    scale: 2,
    nullable: true,
    transformer: numericTransformer,
  })
  durationSeconds: number | null;

  @Column({ name: 'checksum_sha256', type: 'char', length: 64, nullable: true })
  checksumSha256: string | null;

  @Column({ name: 'check_results', type: 'jsonb', default: () => "'[]'" })
  checkResults: MediaCheckResult[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
