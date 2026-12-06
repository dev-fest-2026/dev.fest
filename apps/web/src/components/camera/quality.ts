/**
 * Quick on-device photo check before upload: is the frame too dark, or blurry?
 * Heuristics, not a verdict — the intern can still send the photo.
 */
export interface QualityReport {
  /** Mean luma, 0–255. */
  brightness: number;
  /** Variance of the Laplacian on a small greyscale copy; low means few sharp edges. */
  sharpness: number;
  tooDark: boolean;
  blurry: boolean;
}

export const QUALITY_LIMITS = {
  minBrightness: 45,
  minSharpness: 30,
  /** Width the frame is scaled to before measuring, for speed. */
  sampleWidth: 320,
} as const;

export function measureQuality(source: CanvasImageSource, width: number, height: number): QualityReport {
  const w = QUALITY_LIMITS.sampleWidth;
  const h = Math.max(1, Math.round((height / width) * w));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const luma = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < luma.length; i++) {
    const y = 0.299 * data[i * 4]! + 0.587 * data[i * 4 + 1]! + 0.114 * data[i * 4 + 2]!;
    luma[i] = y;
    sum += y;
  }
  const brightness = sum / luma.length;

  let n = 0;
  let mean = 0;
  let m2 = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = luma[i - 1]! + luma[i + 1]! + luma[i - w]! + luma[i + w]! - 4 * luma[i]!;
      n++;
      const d = lap - mean;
      mean += d / n;
      m2 += d * (lap - mean);
    }
  }
  const sharpness = n > 1 ? m2 / (n - 1) : 0;

  return {
    brightness,
    sharpness,
    tooDark: brightness < QUALITY_LIMITS.minBrightness,
    blurry: sharpness < QUALITY_LIMITS.minSharpness,
  };
}

/** Measures an image file (e.g. chosen from the gallery). */
export async function measureImageFile(file: Blob): Promise<QualityReport> {
  const bitmap = await createImageBitmap(file);
  try {
    return measureQuality(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}
