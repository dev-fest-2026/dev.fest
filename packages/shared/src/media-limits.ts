import type { MediaKind } from './enums.js';

const MB = 1024 * 1024;

/** Upload rules, enforced by the API and shown/pre-checked by the web app. */
export const MEDIA_LIMITS = {
  image: {
    maxBytes: 10 * MB,
    contentTypes: ['image/jpeg', 'image/png', 'image/webp'],
    minWidth: 320,
    minHeight: 240,
  },
  video: {
    maxBytes: 100 * MB,
    contentTypes: ['video/mp4', 'video/webm', 'video/quicktime'],
    maxDurationSeconds: 60,
    minWidth: 320,
    minHeight: 240,
  },
  /** Source manuals. Sent to Gemini inline, so kept well under its ~20 MB request limit. */
  pdf: {
    maxBytes: 10 * MB,
    contentTypes: ['application/pdf'],
    maxPages: 30,
  },
} as const satisfies Record<MediaKind, unknown>;

export function mediaKindForContentType(contentType: string): MediaKind | null {
  const base = contentType.split(';')[0]!.trim().toLowerCase();
  if ((MEDIA_LIMITS.image.contentTypes as readonly string[]).includes(base)) return 'image';
  if ((MEDIA_LIMITS.video.contentTypes as readonly string[]).includes(base)) return 'video';
  if ((MEDIA_LIMITS.pdf.contentTypes as readonly string[]).includes(base)) return 'pdf';
  return null;
}
