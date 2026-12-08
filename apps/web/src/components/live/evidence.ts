import { OBSERVE_HISTORY_MAX, type PreviousFrame } from '@guidelens/shared';
import { changedShare, tolerantChangedShare, type Thumb } from './change';

/**
 * Visual evidence kept while Gemini is busy or the gap holds the next look back (pixel signals only,
 * no model). Without it, an action done between two looks is seen only as its end state; with it,
 * the next look also gets a few frames of the action itself (POST /observe `previousFrames`).
 *
 * A keyframe is kept when the picture differs visibly (the same tolerant test as change detection)
 * from the last kept frame, or from the last look's frame when none is kept yet, at most once every
 * `minEveryMs`. So the states the scene went through are kept, whatever the speed of the movement,
 * and a still or merely trembling scene keeps nothing. At most OBSERVE_HISTORY_MAX are kept: when
 * full, the frame most like its predecessor goes (the least new evidence), so before, during and
 * after survive. Bounded in memory (4 small JPEGs + thumbnails), cleared when sent or on a step change.
 */
export interface Keyframe {
  frame: string;
  at: number;
  thumb: Thumb;
}

export const KEYFRAME_MIN_EVERY_MS = 800;

const difference = (a: Thumb, b: Thumb) => {
  const plain = changedShare(a, b);
  return plain > 0 ? tolerantChangedShare(a, b) : 0;
};

export class EvidenceBuffer {
  private frames: Keyframe[] = [];
  /** Thumbnail of the last look's frame: the first keyframe must differ from it. */
  private reference: Thumb | null = null;

  constructor(
    readonly max = OBSERVE_HISTORY_MAX,
    readonly minEveryMs = KEYFRAME_MIN_EVERY_MS,
  ) {}

  get size(): number {
    return this.frames.length;
  }

  /** Should this sample be kept? It must show something new since the last kept frame (or look). */
  wants(now: number, thumb: Thumb, newShare: number): boolean {
    const last = this.frames.at(-1);
    if (last && now - last.at < this.minEveryMs) return false;
    const base = last?.thumb ?? this.reference;
    return !base || difference(base, thumb) > newShare;
  }

  add(keyframe: Keyframe): void {
    this.frames.push(keyframe);
    if (this.frames.length <= this.max) return;
    // Drop the frame that adds least: the one most like the frame before it (or the reference).
    let drop = 0;
    let least = Infinity;
    for (let i = 0; i < this.frames.length - 1; i++) {
      const before = i ? this.frames[i - 1]!.thumb : this.reference;
      const d = before ? difference(before, this.frames[i]!.thumb) : Infinity;
      if (d < least) [least, drop] = [d, i];
    }
    this.frames.splice(drop, 1);
  }

  /**
   * The frames for one look, oldest first, timed against the current frame; empties the buffer and
   * makes the current frame the new reference. A kept frame that looks like the current one adds
   * nothing and is left out.
   */
  take(now: number, current: Thumb | null, newShare: number): PreviousFrame[] {
    const out = this.frames
      .filter((f) => !current || difference(f.thumb, current) > newShare)
      .map((f) => ({ frame: f.frame, secondsAgo: Math.round(Math.max(0, now - f.at) / 100) / 10 }));
    this.frames = [];
    this.reference = current;
    return out;
  }

  /** A new baseline (step start, check, camera open): nothing kept, compare against this picture. */
  clear(reference: Thumb | null = null): void {
    this.frames = [];
    this.reference = reference;
  }
}
