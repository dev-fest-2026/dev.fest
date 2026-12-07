/**
 * Overlay boxes (ARCHITECTURE §5.1 overlay renderer; guide 04 P7). Gemini gives boxes as
 * [ymin, xmin, ymax, xmax] on a 0–1000 grid of the frame it saw, which is never mirrored. When the
 * preview is mirrored (front camera) only the x axis is flipped here, so labels stay readable.
 *
 * Boxes are about one analysed frame: LiveGuide shows them only while the live picture still
 * matches that frame (Heartbeat.onScene), for the same step, and not during a check, so a stale box
 * is never drawn over a newer picture.
 */
export interface OverlayBox {
  label: string;
  /** Percent of the preview. */
  top: number;
  left: number;
  width: number;
  height: number;
}

const clamp = (v: number) => Math.min(1000, Math.max(0, v));

export function overlayBoxes(highlights: { label: string; box2d: number[] }[], mirrored: boolean): OverlayBox[] {
  return highlights.flatMap(({ label, box2d }) => {
    const [y0, x0, y1, x1] = box2d.map(clamp) as [number, number, number, number];
    if (y1 <= y0 || x1 <= x0) return [];
    const left = mirrored ? 1000 - x1 : x0;
    return [{ label, top: y0 / 10, left: left / 10, width: (x1 - x0) / 10, height: (y1 - y0) / 10 }];
  });
}
