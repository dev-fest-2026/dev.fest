import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  mediaKindForContentType,
  type MediaRejected,
  type PublicUser,
  STAFF_ROLES,
  VISUAL_MEDIA_KINDS,
} from '@guidelens/shared';
import { InjectDisk, type StorageDisk, type StoredUpload } from '@nestjs/storage';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StepSubmission } from '../attempts/step-submission.entity.js';
import { MEDIA_DISK } from '../storage/media-disk.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { Task } from '../tasks/task.entity.js';
import { TaskVersion } from '../tasks/task-version.entity.js';
import { MediaAsset } from './media-asset.entity.js';
import { evaluateMedia } from './media-checks.js';
import { extractPdfPage } from './pdf-page.js';
import { MediaProbeService } from './media-probe.service.js';

export const isStaff = (user: PublicUser) => (STAFF_ROLES as readonly string[]).includes(user.role);

/** Photos and videos; a PDF is only ever a source manual. */
export const isVisualMedia = (asset: Pick<MediaAsset, 'kind'>) =>
  (VISUAL_MEDIA_KINDS as readonly string[]).includes(asset.kind);

@Injectable()
export class MediaService {
  constructor(
    @InjectRepository(MediaAsset) private readonly assets: Repository<MediaAsset>,
    @InjectRepository(StepMedia) private readonly stepMedia: Repository<StepMedia>,
    @InjectRepository(StepSubmission) private readonly submissions: Repository<StepSubmission>,
    @InjectRepository(Task) private readonly tasks: Repository<Task>,
    @InjectRepository(TaskVersion) private readonly versions: Repository<TaskVersion>,
    @InjectDisk(MEDIA_DISK) private readonly disk: StorageDisk,
    private readonly probe: MediaProbeService,
  ) {}

  /**
   * Runs the automatic checks on a file the upload engine already stored.
   * Passes → saved as `ready`. Fails → the file is deleted and a 422 lists the checks.
   */
  async acceptUpload(file: StoredUpload, user: PublicUser): Promise<MediaAsset> {
    const kind = mediaKindForContentType(file.contentType);
    if (!kind) {
      await this.disk.delete(file.key);
      throw new UnprocessableEntityException('Unsupported file type');
    }

    const facts = await this.probe.probe(this.disk, file.key, kind, file.size);
    const checks = evaluateMedia({
      kind,
      contentType: file.contentType,
      sizeBytes: file.size,
      width: facts.width,
      height: facts.height,
      durationSeconds: facts.durationSeconds,
      pageCount: facts.pageCount,
      readable: facts.readable,
    });

    if (checks.some((c) => !c.passed)) {
      await this.disk.delete(file.key);
      const body: MediaRejected = {
        statusCode: 422,
        message: 'The file did not pass the upload checks',
        checks,
      };
      throw new UnprocessableEntityException(body);
    }

    return this.assets.save(
      this.assets.create({
        uploadedById: user.id,
        kind,
        status: 'ready',
        contentType: file.contentType,
        sizeBytes: file.size,
        storageKey: file.key,
        originalFilename: file.originalname?.slice(0, 255) || null,
        width: facts.width,
        height: facts.height,
        durationSeconds: facts.durationSeconds,
        pageCount: facts.pageCount,
        checksumSha256: facts.checksumSha256,
        checkResults: checks,
      }),
    );
  }

  /**
   * Who may see a file: staff — everything; others — their own uploads, the reference media
   * of published tasks, and the reference media of the versions their attempts are pinned to.
   */
  async findVisible(id: string, user: PublicUser): Promise<MediaAsset> {
    const asset = await this.assets.findOneBy({ id });
    if (!asset) throw new NotFoundException('Media not found');
    if (isStaff(user) || asset.uploadedById === user.id) return asset;

    const onPublishedTask = await this.stepMedia
      .createQueryBuilder('sm')
      .innerJoin('sm.step', 'step')
      .innerJoin('step.task', 'task')
      .where('sm.media_id = :id', { id })
      .andWhere("task.status = 'published'")
      .getExists();
    if (onPublishedTask) return asset;

    const onPinnedVersion = await this.versions
      .createQueryBuilder('v')
      .innerJoin('attempts', 'a', 'a.task_version_id = v.id')
      .where('a.intern_id = :userId', { userId: user.id })
      .andWhere('v.steps @> CAST(:needle AS jsonb)', { needle: inSnapshot(id) })
      .getExists();
    if (!onPinnedVersion) throw new NotFoundException('Media not found');
    return asset;
  }

  /** The whole file. For small files only (PDF manuals are capped at 10 MB). */
  async readBytes(asset: MediaAsset): Promise<Buffer> {
    const { body } = await this.disk.get(asset.storageKey);
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  /**
   * One page of a PDF manual as a one-page PDF, for the server to show Gemini the real source
   * page (StepContext.sourcePage). Server-side only: callers check access first.
   */
  async pagePdf(mediaId: string, page: number): Promise<Buffer> {
    const asset = await this.assets.findOneBy({ id: mediaId });
    if (!asset || asset.kind !== 'pdf') throw new NotFoundException('Manual not found');
    if (asset.pageCount !== null && page > asset.pageCount) {
      throw new NotFoundException(`The manual has ${asset.pageCount} pages`);
    }
    return extractPdfPage(await this.readBytes(asset), page);
  }

  /**
   * Deletes an unused file. Owner or staff; refused while a step, a published version, a
   * submission or a task (as its manual) uses it.
   */
  async remove(id: string, user: PublicUser): Promise<void> {
    const asset = await this.findVisible(id, user);
    if (!isStaff(user) && asset.uploadedById !== user.id) {
      throw new ForbiddenException('You can only delete your own uploads');
    }
    const [onStep, onVersion, onSubmission, asSource] = await Promise.all([
      this.stepMedia.existsBy({ mediaId: id }),
      this.versions
        .createQueryBuilder('v')
        .where('v.steps @> CAST(:needle AS jsonb) OR v.source_media_id = :id', { needle: inSnapshot(id), id })
        .getExists(),
      this.submissions.existsBy({ mediaId: id }),
      this.tasks.existsBy({ sourceMediaId: id }),
    ]);
    if (onStep || onVersion || onSubmission || asSource) {
      throw new ConflictException('This file is still used by a step, a submission or a task');
    }
    await this.assets.delete({ id });
    await this.disk.delete(asset.storageKey);
  }

  get mediaDisk(): StorageDisk {
    return this.disk;
  }
}

/** jsonb containment needle: a TaskVersion step list that references media `id`. */
function inSnapshot(id: string): string {
  return JSON.stringify([{ mediaIds: [id] }]);
}
