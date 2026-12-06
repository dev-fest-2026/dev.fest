import { Module } from '@nestjs/common';
import { StorageModule } from '@nestjs/storage';
import { createMediaDisk, MEDIA_DISK } from './media-disk.js';

@Module({
  imports: [
    StorageModule.forRootAsync({
      isGlobal: true,
      useFactory: () => ({
        default: MEDIA_DISK,
        disks: { [MEDIA_DISK]: createMediaDisk() },
      }),
    }),
  ],
})
export class MediaStorageModule {}
