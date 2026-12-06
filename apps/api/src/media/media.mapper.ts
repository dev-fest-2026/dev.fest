import type { MediaAsset as MediaAssetDto } from '@guidelens/shared';
import type { MediaAsset } from './media-asset.entity.js';

export function toMediaDto(asset: MediaAsset): MediaAssetDto {
  return {
    id: asset.id,
    kind: asset.kind,
    status: asset.status,
    contentType: asset.contentType,
    sizeBytes: asset.sizeBytes,
    width: asset.width,
    height: asset.height,
    durationSeconds: asset.durationSeconds,
    pageCount: asset.pageCount,
    originalFilename: asset.originalFilename,
    checkResults: asset.checkResults,
    contentPath: `/api/media/${asset.id}/content`,
    createdAt: asset.createdAt.toISOString(),
  };
}
