import { MEDIA_LIMITS } from '@guidelens/shared';
import { detectVideoType, evaluateMedia, type MediaFacts } from './media-checks.js';

const image: MediaFacts = {
  kind: 'image',
  contentType: 'image/jpeg',
  sizeBytes: 500_000,
  width: 1280,
  height: 720,
  durationSeconds: null,
  readable: true,
};
const video: MediaFacts = { ...image, kind: 'video', contentType: 'video/mp4', durationSeconds: 12 };

const failed = (facts: MediaFacts) => evaluateMedia(facts).filter((c) => !c.passed).map((c) => c.id);

describe('evaluateMedia', () => {
  it('passes a normal photo and a normal video', () => {
    expect(failed(image)).toEqual([]);
    expect(failed(video)).toEqual([]);
    expect(evaluateMedia(video).map((c) => c.id)).toContain('max-duration');
    expect(evaluateMedia(image).map((c) => c.id)).not.toContain('max-duration');
  });

  it('rejects an image over the image size limit, even though videos may be bigger', () => {
    expect(failed({ ...image, sizeBytes: MEDIA_LIMITS.image.maxBytes + 1 })).toEqual(['max-size']);
  });

  it('rejects a picture below the minimum resolution', () => {
    expect(failed({ ...image, width: 200, height: 150 })).toEqual(['min-resolution']);
  });

  it('rejects a file it cannot read, and unknown dimensions', () => {
    expect(failed({ ...image, readable: false, width: null, height: null })).toEqual([
      'readable',
      'min-resolution',
    ]);
  });

  it('rejects a video longer than the limit', () => {
    const long = MEDIA_LIMITS.video.maxDurationSeconds + 0.5;
    expect(failed({ ...video, durationSeconds: long })).toEqual(['max-duration']);
  });

  it('accepts a browser recording with no stored length, and says so', () => {
    const checks = evaluateMedia({ ...video, contentType: 'video/webm', durationSeconds: null });
    const duration = checks.find((c) => c.id === 'max-duration');
    expect(duration?.passed).toBe(true);
    expect(duration?.message).toMatch(/not stored/);
  });

  it('rejects a type outside the allowed list', () => {
    expect(failed({ ...image, contentType: 'image/gif' })).toEqual(['file-type']);
  });
});

describe('detectVideoType', () => {
  const box = (brand: string) =>
    Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftyp' + brand, 'latin1'), Buffer.alloc(16)]);

  it('detects MP4 and QuickTime from the ftyp box', () => {
    expect(detectVideoType(box('isom'))).toBe('video/mp4');
    expect(detectVideoType(box('qt  '))).toBe('video/quicktime');
  });

  it('detects WebM from the EBML header', () => {
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('....B\x82\x84webm', 'latin1')]);
    expect(detectVideoType(webm)).toBe('video/webm');
  });

  it('returns undefined for anything else', () => {
    expect(detectVideoType(Buffer.from('hello world, not a video'))).toBeUndefined();
  });
});
