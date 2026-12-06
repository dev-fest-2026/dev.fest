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
} from '@guidelens/shared';
import { InjectDisk, type StorageDisk, type StoredUpload } from '@nestjs/storage';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StepSubmission } from '../attempts/step-submission.entity.js';
import { MEDIA_DISK } from '../storage/media-disk.js';
import { StepMedia } from '../tasks/step-media.entity.js';
import { MediaAsset } from './media-asset.entity.js';
import { evaluateMedia } from './media-checks.js';
import { MediaProbeService } from './media-probe.service.js';

export const isStaff = (user: PublicUser) => (STAFF_ROLES as readonly string[]).includes(user.role);

@Injectable()
export class MediaService {
  constructor(
    @InjectRepository(MediaAsset) private readonly assets: Repository<MediaAsset>,
    @InjectRepository(StepMedia) private readonly stepMedia: Repository<StepMedia>,
    @InjectRepository(StepSubmission) private readonly submissions: Repository<StepSubmission>,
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
        checksumSha256: facts.checksumSha256,
        checkResults: checks,
      }),
    );
  }

  /**
   * Who may see a file: staff — everything; others — their own uploads and the reference
   * media of published tasks.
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
    if (!onPublishedTask) throw new NotFoundException('Media not found');
    return asset;
  }

  /** Deletes an unused file. Owner or staff; refused while a step or a submission uses it. */
  async remove(id: string, user: PublicUser): Promise<void> {
    const asset = await this.findVisible(id, user);
    if (!isStaff(user) && asset.uploadedById !== user.id) {
      throw new ForbiddenException('You can only delete your own uploads');
    }
    const [onStep, onSubmission] = await Promise.all([
      this.stepMedia.existsBy({ mediaId: id }),
      this.submissions.existsBy({ mediaId: id }),
    ]);
    if (onStep || onSubmission) {
      throw new ConflictException('This file is still used by a step or a submission');
    }
    await this.assets.delete({ id });
    await this.disk.delete(asset.storageKey);
  }

  get mediaDisk(): StorageDisk {
    return this.disk;
  }
}
