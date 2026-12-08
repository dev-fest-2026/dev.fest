import { OBSERVE_HISTORY_MAX, type PreviousFrame } from '@guidelens/shared';

/**
 * Visual evidence kept while Gemini is busy or the gap holds the next look back (pixel signals only,
 * no model). Without it, an action done between two looks is seen only as its end state; with it,
 * the next look also gets a few frames of the action itself (POST /observe `previousFrames`).
 *
 * A keyframe is kept when the scene settles after movement (an action step just ended), or at most
 * once every `movingEveryMs` while it keeps moving. At most OBSERVE_HISTORY_MAX are kept: when full,
 * the oldest "moving" frame goes first, so the settled states survive. Cleared when sent.
 */
export type KeyframeReason = 'settled' | 'moving';
export interface Keyframe {
  frame: string;
  at: number;
  reason: KeyframeReason;
}

export const KEYFRAME_MOVING_EVERY_MS = 1500;

export class EvidenceBuffer {
  private frames: Keyframe[] = [];

  constructor(
    readonly max = OBSERVE_HISTORY_MAX,
    readonly movingEveryMs = KEYFRAME_MOVING_EVERY_MS,
  ) {}

  get size(): number {
    return this.frames.length;
  }

  /** Should this sample be kept? `settled`: moving at the last sample, still now. */
  wants(now: number, moving: boolean, settled: boolean): KeyframeReason | null {
    if (settled) return 'settled';
    const last = this.frames.at(-1);
    if (moving && (!last || now - last.at >= this.movingEveryMs)) return 'moving';
    return null;
  }

  add(keyframe: Keyframe): void {
    this.frames.push(keyframe);
    if (this.frames.length <= this.max) return;
    const moving = this.frames.findIndex((f) => f.reason === 'moving');
    this.frames.splice(moving >= 0 ? moving : 0, 1);
  }

  /**
   * The frames for one look, oldest first, timed against the current frame; empties the buffer.
   * Frames taken after `lastMotionAt` show the same still picture as the current frame: left out.
   */
  take(now: number, lastMotionAt = Infinity): PreviousFrame[] {
    const out = this.frames
      .filter((f) => f.at <= lastMotionAt)
      .map((f) => ({ frame: f.frame, secondsAgo: Math.round(Math.max(0, now - f.at) / 100) / 10 }));
    this.frames = [];
    return out;
  }

  clear(): void {
    this.frames = [];
  }
}
