import { describe, expect, it } from 'vitest';
import { overlayBoxes } from './overlay';

describe('overlay boxes', () => {
  it('maps the 0–1000 box to percent of the preview', () => {
    expect(overlayBoxes([{ label: 'thumb', box2d: [100, 200, 500, 300] }], false)).toEqual([
      { label: 'thumb', top: 10, left: 20, width: 10, height: 40 },
    ]);
  });

  it('flips only x for a mirrored (front camera) preview', () => {
    expect(overlayBoxes([{ label: 'thumb', box2d: [100, 200, 500, 300] }], true)[0]).toMatchObject({ left: 70, width: 10 });
  });

  it('clamps boxes to the frame and drops empty ones', () => {
    const boxes = overlayBoxes(
      [
        { label: 'edge', box2d: [-50, 900, 400, 1200] },
        { label: 'empty', box2d: [300, 300, 300, 400] },
      ],
      false,
    );
    expect(boxes).toEqual([{ label: 'edge', top: 0, left: 90, width: 10, height: 40 }]);
  });
});
