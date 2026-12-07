import type { StepContext } from '@guidelens/shared';
import { In, type Repository } from 'typeorm';
import type { MediaAsset } from '../media/media-asset.entity.js';
import type { MediaService } from '../media/media.service.js';
import type { VisionImage } from './vision-input.js';

/** Most reference photos sent with one vision request (cost and latency). */
export const MAX_REFERENCES = 3;

/** The current step's reference photos, as bytes for a vision request. */
export async function referenceImages(
  context: StepContext,
  media: Repository<MediaAsset>,
  mediaService: MediaService,
): Promise<VisionImage[]> {
  const ids = (context.step?.media ?? [])
    .filter((m) => m.kind === 'image')
    .slice(0, MAX_REFERENCES)
    .map((m) => m.id);
  if (ids.length === 0) return [];
  const assets = await media.findBy({ id: In(ids) });
  return Promise.all(assets.map(async (a) => ({ bytes: await mediaService.readBytes(a), mimeType: a.contentType })));
}
