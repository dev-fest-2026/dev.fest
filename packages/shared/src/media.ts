import { z } from 'zod';
import { MEDIA_KINDS, MEDIA_STATUSES } from './enums.js';

/** Ids of the automatic upload checks, in the order they are shown. */
export const MEDIA_CHECK_IDS = [
  'file-type',
  'max-size',
  'readable',
  'min-resolution',
  'max-duration',
  'max-pages',
] as const;
export type MediaCheckId = (typeof MEDIA_CHECK_IDS)[number];

export const mediaCheckResultSchema = z.object({
  id: z.enum(MEDIA_CHECK_IDS),
  passed: z.boolean(),
  /** Human-readable detail: what was measured, or why it failed. */
  message: z.string(),
});
export type MediaCheckResult = z.infer<typeof mediaCheckResultSchema>;

export const mediaAssetSchema = z.object({
  id: z.uuid(),
  kind: z.enum(MEDIA_KINDS),
  status: z.enum(MEDIA_STATUSES),
  contentType: z.string(),
  sizeBytes: z.number(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  durationSeconds: z.number().nullable(),
  /** PDFs only. */
  pageCount: z.number().int().nullable(),
  originalFilename: z.string().nullable(),
  checkResults: z.array(mediaCheckResultSchema),
  /** Relative API path that streams the file (send the session cookie). */
  contentPath: z.string(),
  createdAt: z.iso.datetime(),
});
export type MediaAsset = z.infer<typeof mediaAssetSchema>;

/** Body of a 422 when an upload fails its checks. Nothing is stored. */
export const mediaRejectedSchema = z.object({
  statusCode: z.literal(422),
  message: z.string(),
  checks: z.array(mediaCheckResultSchema),
});
export type MediaRejected = z.infer<typeof mediaRejectedSchema>;
