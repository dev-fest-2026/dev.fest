import '../auth/auth.types.js';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MEDIA_LIMITS, type MediaAsset, type PublicUser } from '@guidelens/shared';
import { CurrentUser } from '@nestjs/authentication';
import { serveFile, uploadToDisk, type StoredUpload } from '@nestjs/storage';
import type { Request, Response } from 'express';
import { MEDIA_DISK } from '../storage/media-disk.js';
import { detectExtraType } from './media-checks.js';
import { toMediaDto } from './media.mapper.js';
import { MediaService } from './media.service.js';

const ALLOWED_TYPES = [
  ...MEDIA_LIMITS.image.contentTypes,
  ...MEDIA_LIMITS.video.contentTypes,
  ...MEDIA_LIMITS.pdf.contentTypes,
];
const MAX_BYTES = Math.max(MEDIA_LIMITS.image.maxBytes, MEDIA_LIMITS.video.maxBytes, MEDIA_LIMITS.pdf.maxBytes);

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /**
   * multipart/form-data with one `file` field. The type is detected from the bytes before
   * anything is stored (415 otherwise): images, videos and PDF manuals; over 100 MB is refused (413).
   * Then the per-kind checks run (422 on failure).
   */
  @Post()
  @UseInterceptors(
    FileInterceptor('file', {
      storage: uploadToDisk({
        disk: MEDIA_DISK,
        contentTypes: ALLOWED_TYPES,
        detectContentType: (bytes) => detectExtraType(bytes),
        contentTypeSampleBytes: 64,
        key: (file) => {
          const now = new Date();
          const month = String(now.getUTCMonth() + 1).padStart(2, '0');
          return `media/${now.getUTCFullYear()}/${month}/${randomUUID()}${file.extension}`;
        },
      }),
      limits: { fileSize: MAX_BYTES, files: 1 },
    }),
  )
  async upload(
    @UploadedFile() file: StoredUpload | undefined,
    @CurrentUser() user: PublicUser,
  ): Promise<MediaAsset> {
    if (!file) throw new BadRequestException('Send the file in a multipart field named "file"');
    return toMediaDto(await this.media.acceptUpload(file, user));
  }

  @Get(':id')
  async get(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
  ): Promise<MediaAsset> {
    return toMediaDto(await this.media.findVisible(id, user));
  }

  /** Streams the file (Range supported, so videos can seek). Same access rule as GET /media/:id. */
  @Get(':id/content')
  async content(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: PublicUser,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const asset = await this.media.findVisible(id, user);
    return serveFile(this.media.mediaDisk, asset.storageKey, {
      req,
      res,
      disposition: 'inline',
      cacheControl: 'private, max-age=3600',
    });
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: PublicUser) {
    await this.media.remove(id, user);
  }
}
