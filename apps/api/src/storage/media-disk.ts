import { InMemoryDisk, LocalDisk, S3Disk, type StorageDisk } from '@nestjs/storage';

/** Name of the disk that holds uploaded images and videos. */
export const MEDIA_DISK = 'media';

/**
 * STORAGE_DRIVER picks where files go:
 * - `s3`     (default) S3-compatible store: RustFS in Docker, AWS S3 / R2 / GCS in production
 * - `local`  a folder on this machine (no Docker needed)
 * - `memory` in-process, for tests
 */
export function createMediaDisk(env: NodeJS.ProcessEnv = process.env): StorageDisk {
  const driver = env.STORAGE_DRIVER ?? 's3';
  switch (driver) {
    case 'memory':
      return new InMemoryDisk();
    case 'local':
      return new LocalDisk({ root: env.STORAGE_LOCAL_ROOT ?? '.storage' });
    case 's3': {
      const { S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY } = env;
      if (!S3_BUCKET || !S3_ACCESS_KEY_ID || !S3_SECRET_ACCESS_KEY) {
        throw new Error(
          'STORAGE_DRIVER=s3 needs S3_BUCKET, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY',
        );
      }
      return new S3Disk({
        bucket: S3_BUCKET,
        region: env.S3_REGION ?? 'us-east-1',
        endpoint: env.S3_ENDPOINT || undefined,
        // Self-hosted S3 stores (RustFS, MinIO) need path-style URLs.
        forcePathStyle: env.S3_FORCE_PATH_STYLE !== 'false',
        credentials: { accessKeyId: S3_ACCESS_KEY_ID, secretAccessKey: S3_SECRET_ACCESS_KEY },
        timeout: '30s',
      });
    }
    default:
      throw new Error(`Unknown STORAGE_DRIVER "${driver}" (use s3, local or memory)`);
  }
}
