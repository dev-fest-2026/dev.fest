import { describe, expect, it } from 'vitest';
import { THUMB_W } from './change';
import type { Gray } from './flow';
import { centreShift, DEFAULT_FLOW_SETTINGS, FLOW_H, FLOW_W, FlowTracker } from './flowSignals';

/** Textured 160×120 scene, shifted by (dx, dy); a square patch can be moved on its own. */
function frame({ dx = 0, dy = 0, patch = 0, flat = false } = {}): Gray {
  const data = new Float32Array(FLOW_W * FLOW_H);
  for (let y = 0; y < FLOW_H; y++)
    for (let x = 0; x < FLOW_W; x++) {
      let X = x - dx;
      const Y = y - dy;
      if (X >= 90 + patch && X < 130 + patch && Y >= 40 && Y < 80) X -= patch; // the patch moves by `patch`
      data[y * FLOW_W + x] = flat ? 128 : 128 + 50 * Math.sin(X * 0.45) * Math.cos(Y * 0.37) + 30 * Math.sin((X + 2 * Y) * 0.21);
    }
  return { data, w: FLOW_W, h: FLOW_H };
}

const STEP = 100; // 10 fps

describe('flow signal source (experiment)', () => {
  it('the frame-centre shift of a camera model', () => {
    expect(centreShift(null)).toEqual({ dx: 0, dy: 0 });
    expect(centreShift({ dx: 3, dy: -2, scale: 1, angle: 0, inliers: 10, total: 10 })).toEqual({ dx: 3, dy: -2 });
  });

  it('a still textured view settles after stillMs; a blank view gives no cue', () => {
    const t = new FlowTracker();
    for (let i = 0; i <= 10; i++) t.process(frame(), i * STEP);
    expect(t.cue(10 * STEP)).toMatchObject({ moving: false, covering: false, withPixels: false }); // enough points

    const blank = new FlowTracker();
    for (let i = 0; i <= 3; i++) blank.process(frame({ flat: true }), i * STEP);
    expect(blank.cue(3 * STEP)).toBeUndefined();
  });

  it('a camera pan is movement, and its drift reaches the heartbeat in thumbnail pixels, once', () => {
    const t = new FlowTracker();
    for (let i = 0; i <= 5; i++) t.process(frame({ dx: 2 * i }), i * STEP); // 2 px per frame, 10 px in all
    const cue = t.cue(5 * STEP)!;
    expect(cue.moving).toBe(true);
    expect(cue.shift!.dx).toBeCloseTo((10 * THUMB_W) / FLOW_W, 0);
    expect(Math.abs(cue.shift!.dy)).toBeLessThan(0.2);
    expect(t.cue(5 * STEP)!.shift).toEqual({ dx: 0, dy: 0 }); // handed over once
  });

  it('a small part moving on its own is movement, without camera drift', () => {
    const t = new FlowTracker();
    for (let i = 0; i <= 10; i++) t.process(frame(), i * STEP);
    t.cue(10 * STEP);
    for (let i = 1; i <= 4; i++) t.process(frame({ patch: 2 * i }), (10 + i) * STEP);
    const cue = t.cue(14 * STEP)!;
    expect(cue.moving).toBe(true);
    expect(Math.hypot(cue.shift!.dx, cue.shift!.dy)).toBeLessThan(0.5);
    expect(t.last!.local).toBeGreaterThan(DEFAULT_FLOW_SETTINGS.localShare);
    // Once the part stops, the moment settles after stillMs.
    for (let i = 1; i <= 8; i++) t.process(frame({ patch: 8 }), (14 + i) * STEP);
    expect(t.cue(22 * STEP)!.moving).toBe(false);
  });

  it('trusts the drift of a measured pan, not of a frame where most tracks were lost', () => {
    const t = new FlowTracker();
    for (let i = 0; i <= 5; i++) t.process(frame({ dx: 2 * i }), i * STEP);
    expect(t.cue(5 * STEP)!.shiftTrusted).toBe(true);
    // An unrelated view (a large jump): most tracks fail, the drift cannot be trusted.
    t.process(frame({ dx: 60, dy: 37 }), 6 * STEP);
    expect(t.cue(6 * STEP)?.shiftTrusted ?? false).toBe(false);
  });
});
