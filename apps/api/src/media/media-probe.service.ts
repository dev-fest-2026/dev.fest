import { createHash } from 'node:crypto';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { MediaKind } from '@guidelens/shared';
import type { StorageDisk } from '@nestjs/storage';
import { imageSize } from 'image-size';
import mediaInfoFactory, { type MediaInfo } from 'mediainfo.js';
import { PDFDocument } from 'pdf-lib';

export interface ProbeResult {
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  pageCount: number | null;
  readable: boolean;
  checksumSha256: string;
}

/** Reads dimensions/duration and a checksum from a stored file, using ranged reads (no full copy in memory). */
@Injectable()
export class MediaProbeService implements OnModuleDestroy {
  private readonly logger = new Logger(MediaProbeService.name);
  private mediaInfo?: Promise<MediaInfo<'object'>>;
  /** One MediaInfo instance can analyse one file at a time: video probes queue here. */
  private videoQueue: Promise<unknown> = Promise.resolve();

  async probe(disk: StorageDisk, key: string, kind: MediaKind, sizeBytes: number): Promise<ProbeResult> {
    const [facts, checksumSha256] = await Promise.all([
      kind === 'image'
        ? this.probeImage(disk, key)
        : kind === 'pdf'
          ? this.probePdf(disk, key, sizeBytes)
          : this.enqueueVideo(disk, key, sizeBytes),
      this.checksum(disk, key),
    ]);
    return { pageCount: null, ...facts, checksumSha256 };
  }

  private async probeImage(disk: StorageDisk, key: string) {
    try {
      // Every supported format stores its size in the first bytes.
      const head = await this.readRange(disk, key, 0, 128 * 1024);
      const { width, height } = imageSize(head);
      return { width: width ?? null, height: height ?? null, durationSeconds: null, readable: !!width && !!height };
    } catch (error) {
      this.logger.warn(`Could not read image ${key}: ${String(error)}`);
      return { width: null, height: null, durationSeconds: null, readable: false };
    }
  }

  /** Parses the whole PDF (size is capped at 10 MB) to prove it opens and count its pages. */
  private async probePdf(disk: StorageDisk, key: string, sizeBytes: number) {
    const none = { width: null, height: null, durationSeconds: null };
    try {
      const doc = await PDFDocument.load(await this.readRange(disk, key, 0, sizeBytes), {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      if (doc.isEncrypted) return { ...none, pageCount: null, readable: false };
      return { ...none, pageCount: doc.getPageCount(), readable: true };
    } catch (error) {
      this.logger.warn(`Could not read PDF ${key}: ${String(error)}`);
      return { ...none, pageCount: null, readable: false };
    }
  }

  private enqueueVideo(disk: StorageDisk, key: string, sizeBytes: number) {
    const run = this.videoQueue.then(() => this.probeVideo(disk, key, sizeBytes));
    this.videoQueue = run.catch(() => undefined);
    return run;
  }

  private async probeVideo(disk: StorageDisk, key: string, sizeBytes: number) {
    try {
      const mi = await this.getMediaInfo();
      const result = await mi.analyzeData(sizeBytes, (size, offset) =>
        this.readRange(disk, key, offset, size),
      );
      const tracks = result.media?.track ?? [];
      const video = tracks.find((t) => t['@type'] === 'Video');
      const general = tracks.find((t) => t['@type'] === 'General');
      if (!video) return { width: null, height: null, durationSeconds: null, readable: false };
      const duration = Number(video.Duration ?? general?.Duration);
      return {
        width: typeof video.Width === 'number' ? video.Width : null,
        height: typeof video.Height === 'number' ? video.Height : null,
        durationSeconds: Number.isFinite(duration) && duration > 0 ? duration : null,
        readable: true,
      };
    } catch (error) {
      this.logger.warn(`Could not read video ${key}: ${String(error)}`);
      return { width: null, height: null, durationSeconds: null, readable: false };
    }
  }

  private async checksum(disk: StorageDisk, key: string): Promise<string> {
    const hash = createHash('sha256');
    const { body } = await disk.get(key);
    for await (const chunk of body) hash.update(chunk as Buffer);
    return hash.digest('hex');
  }

  private async readRange(disk: StorageDisk, key: string, start: number, length: number): Promise<Uint8Array> {
    if (length <= 0) return new Uint8Array();
    const { body } = await disk.get(key, { range: { start, end: start + length - 1 } });
    const chunks: Buffer[] = [];
    for await (const chunk of body) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks);
  }

  private getMediaInfo() {
    // One WASM instance, created on first use.
    this.mediaInfo ??= mediaInfoFactory({ format: 'object' });
    return this.mediaInfo;
  }

  async onModuleDestroy() {
    if (this.mediaInfo) (await this.mediaInfo).close();
  }
}
