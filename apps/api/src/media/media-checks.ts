import {
  MEDIA_LIMITS,
  type MediaCheckResult,
  type MediaKind,
} from '@guidelens/shared';

/** What the probe could read from the stored file. `null` = could not be read. */
export interface MediaFacts {
  kind: MediaKind;
  contentType: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
  /** PDFs only. */
  pageCount?: number | null;
  /** The file parsed as the kind it claims (an image with dimensions, a video with a video track). */
  readable: boolean;
}

const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/**
 * The automatic upload checks. Pure: decides from facts only, so it is unit-tested without files.
 * A failed check rejects the upload.
 */
export function evaluateMedia(facts: MediaFacts): MediaCheckResult[] {
  const limits = MEDIA_LIMITS[facts.kind];
  const checks: MediaCheckResult[] = [];

  checks.push({
    id: 'file-type',
    passed: (limits.contentTypes as readonly string[]).includes(facts.contentType),
    message: `Detected ${facts.contentType} from the file contents`,
  });

  checks.push({
    id: 'max-size',
    passed: facts.sizeBytes <= limits.maxBytes,
    message:
      facts.sizeBytes <= limits.maxBytes
        ? `${mb(facts.sizeBytes)} (limit ${mb(limits.maxBytes)})`
        : `${mb(facts.sizeBytes)} is over the ${mb(limits.maxBytes)} limit for ${facts.kind}s`,
  });

  checks.push({
    id: 'readable',
    passed: facts.readable,
    message: facts.readable
      ? `The ${facts.kind} opens correctly`
      : `The file could not be read as a ${facts.kind} — it may be damaged`,
  });

  if (facts.kind === 'pdf') {
    checks.push(pageCheck(facts.pageCount ?? null));
    return checks;
  }

  const visual = MEDIA_LIMITS[facts.kind];
  if (facts.width !== null && facts.height !== null) {
    const ok = facts.width >= visual.minWidth && facts.height >= visual.minHeight;
    checks.push({
      id: 'min-resolution',
      passed: ok,
      message: ok
        ? `${facts.width}×${facts.height}`
        : `${facts.width}×${facts.height} is below the minimum ${visual.minWidth}×${visual.minHeight}`,
    });
  } else {
    checks.push({
      id: 'min-resolution',
      passed: false,
      message: 'The picture size could not be read',
    });
  }

  if (facts.kind === 'video') {
    const max = MEDIA_LIMITS.video.maxDurationSeconds;
    if (facts.durationSeconds === null) {
      // Browser recordings (WebM from MediaRecorder) often carry no duration. Size still bounds them.
      checks.push({
        id: 'max-duration',
        passed: true,
        message: `Length not stored in the file; size limit applies (max ${max} s)`,
      });
    } else {
      const ok = facts.durationSeconds <= max;
      checks.push({
        id: 'max-duration',
        passed: ok,
        message: ok
          ? `${facts.durationSeconds.toFixed(1)} s (limit ${max} s)`
          : `${facts.durationSeconds.toFixed(1)} s is longer than ${max} s`,
      });
    }
  }

  return checks;
}

function pageCheck(pageCount: number | null): MediaCheckResult {
  const max = MEDIA_LIMITS.pdf.maxPages;
  if (pageCount === null) return { id: 'max-pages', passed: false, message: 'The page count could not be read' };
  const ok = pageCount >= 1 && pageCount <= max;
  return {
    id: 'max-pages',
    passed: ok,
    message: ok ? `${pageCount} pages (limit ${max})` : `${pageCount} pages — manuals can have 1 to ${max} pages`,
  };
}

/**
 * Signatures @nestjs/storage's built-in detection does not cover: PDF and video.
 * PDF: `%PDF-` at byte 0.
 */
export function detectExtraType(bytes: Buffer): string | undefined {
  if (bytes.length >= 5 && bytes.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return detectVideoType(bytes);
}

/**
 * Video signatures, which @nestjs/storage's built-in detection does not cover.
 * MP4/MOV: an ISO-BMFF `ftyp` box at byte 4. WebM: EBML header with a "webm" doctype.
 */
export function detectVideoType(bytes: Buffer): string | undefined {
  if (bytes.length >= 12 && bytes.toString('latin1', 4, 8) === 'ftyp') {
    const brand = bytes.toString('latin1', 8, 12);
    return brand === 'qt  ' ? 'video/quicktime' : 'video/mp4';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x1a &&
    bytes[1] === 0x45 &&
    bytes[2] === 0xdf &&
    bytes[3] === 0xa3 &&
    bytes.subarray(0, 64).toString('latin1').includes('webm')
  ) {
    return 'video/webm';
  }
  return undefined;
}
