import { InMemoryDisk, LocalDisk, S3Disk } from '@nestjs/storage';
import { createMediaDisk } from './media-disk.js';

describe('createMediaDisk', () => {
  it('uses memory for tests', () => {
    expect(createMediaDisk({ STORAGE_DRIVER: 'memory' })).toBeInstanceOf(InMemoryDisk);
  });

  it('uses a local folder when asked', () => {
    expect(
      createMediaDisk({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_ROOT: '/tmp/guidelens-test-disk' }),
    ).toBeInstanceOf(LocalDisk);
  });

  it('defaults to S3 and needs bucket and credentials', () => {
    expect(() => createMediaDisk({})).toThrow(/S3_BUCKET/);
    expect(
      createMediaDisk({
        S3_BUCKET: 'test-bucket',
        S3_ACCESS_KEY_ID: 'k',
        S3_SECRET_ACCESS_KEY: 's',
        S3_ENDPOINT: 'http://localhost:8333',
      }),
    ).toBeInstanceOf(S3Disk);
  });

  it('rejects an unknown driver', () => {
    expect(() => createMediaDisk({ STORAGE_DRIVER: 'ftp' })).toThrow(/Unknown STORAGE_DRIVER/);
  });
});
