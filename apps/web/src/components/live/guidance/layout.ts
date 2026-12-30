/**
 * Grid → preview pixels. The canvas covers the whole preview (the video keeps its aspect ratio, so
 * the 0–1000 grid spans the canvas exactly). A front-camera preview is mirrored, so x is flipped
 * here and the canvas itself is never mirrored: labels stay readable. A rotation seen in a mirror
 * turns the other way, so its direction flips too.
 */
import type { AnchorTracker } from './anchors';
import type { GridBox, GridPoint, Primitive, Scene } from './scene';

export interface View {
  width: number;
  height: number;
  mirrored: boolean;
}
export interface Px {
  x: number;
  y: number;
}

const clamp = (v: number) => Math.min(1000, Math.max(0, v));

export function toPx([y, x]: GridPoint, view: View): Px {
  const gx = clamp(x);
  return { x: ((view.mirrored ? 1000 - gx : gx) / 1000) * view.width, y: (clamp(y) / 1000) * view.height };
}

/** Pixel rectangle of a grid box, or null when it is empty after clamping to the frame. */
export function boxPx(box: GridBox, view: View): { x: number; y: number; w: number; h: number } | null {
  const [y0, x0, y1, x1] = box.map(clamp) as GridBox;
  if (y1 <= y0 || x1 <= x0) return null;
  const a = toPx([y0, x0], view);
  const b = toPx([y1, x1], view);
  return { x: Math.min(a.x, b.x), y: a.y, w: Math.abs(b.x - a.x), h: b.y - a.y };
}

/** A primitive with a non-finite or malformed coordinate is dropped rather than drawn somewhere wrong. */
export function isDrawable(p: Primitive): boolean {
  const ok = (n: unknown) => typeof n === 'number' && Number.isFinite(n);
  const pt = (v: GridPoint) => Array.isArray(v) && v.length === 2 && v.every(ok);
  switch (p.kind) {
    case 'region':
      return Array.isArray(p.box) && p.box.length === 4 && p.box.every(ok);
    case 'marker':
      return pt(p.at);
    case 'arrow':
      return pt(p.from) && pt(p.to);
    case 'rotate':
      return pt(p.at) && ok(p.radius) && p.radius > 0;
    case 'badge':
      return p.text.trim().length > 0;
  }
}

/**
 * Move a primitive placed against an anchor's seeded box (`origin`) to where that box is now: every
 * point keeps its position relative to the box, and sizes scale with it.
 */
export function follow<P extends Exclude<Primitive, { kind: 'badge' }>>(p: P, origin: GridBox, now: GridBox): P {
  const sy = (now[2] - now[0]) / Math.max(origin[2] - origin[0], 1e-6);
  const sx = (now[3] - now[1]) / Math.max(origin[3] - origin[1], 1e-6);
  const pt = ([y, x]: GridPoint): GridPoint => [now[0] + (y - origin[0]) * sy, now[1] + (x - origin[1]) * sx];
  switch (p.kind) {
    case 'region': {
      const [a, b] = [pt([p.box[0], p.box[1]]), pt([p.box[2], p.box[3]])];
      return { ...p, box: [a[0], a[1], b[0], b[1]] };
    }
    case 'marker':
      return { ...p, at: pt(p.at) };
    case 'arrow':
      return { ...p, from: pt(p.from), to: pt(p.to) };
    case 'rotate':
      return { ...p, at: pt(p.at), radius: p.radius * sx };
  }
  return p;
}

export const turnsClockwise = (clockwise: boolean, view: View) => (view.mirrored ? !clockwise : clockwise);

/** Top-left of a label box of size w×h next to an anchor: above it, flipped below near the top, kept inside the view. */
export function labelPos(anchor: Px, w: number, h: number, gap: number, view: View): Px {
  const x = Math.min(Math.max(anchor.x - w / 2, 0), Math.max(view.width - w, 0));
  const above = anchor.y - gap - h;
  const y = above >= 0 ? above : Math.min(anchor.y + gap, Math.max(view.height - h, 0));
  return { x, y };
}

/** The scene as it should look now: anchored primitives moved with their part, lost ones dropped. */
/**
 * Opacity of a tracked graphic from the share of its points still followed: full down to 60 %, then
 * fading towards the loss threshold (30 %, anchors.ts), where it is dropped. It fades only while
 * still tracked, so a fading graphic is still on its part; nothing stays behind once tracking is lost.
 */
export function trackedAlpha(confidence: number): number {
  return Math.min(1, Math.max(0.25, (confidence - 0.3) / 0.3));
}

export function resolveScene(scene: Scene, tracker: Pick<AnchorTracker, 'get' | 'canPlace' | 'clearViewPrompt'> | null, now: number, capturedAt?: number): Scene {
  if (capturedAt !== undefined && (tracker?.clearViewPrompt || !tracker?.canPlace(now, capturedAt))) {
    return scene.filter((p) => p.kind === 'badge' && p.tone === 'caution');
  }
  return scene.flatMap((p): Primitive[] => {
    if (p.kind === 'badge') return [p];
    if (!p.anchor) return p.kind === 'arrow' && p.destinationAnchor ? [] : [p];
    const state = tracker?.get(p.anchor);
    if (!state) return [];
    if (p.kind === 'arrow' && p.destinationAnchor) {
      const destination = tracker?.get(p.destinationAnchor);
      if (!destination) return [];
      const sourceArrow = follow(p, state.origin, state.box);
      const end = follow({ kind: 'marker', at: p.to, tone: p.tone }, destination.origin, destination.box);
      return [{ ...sourceArrow, to: end.at, alpha: trackedAlpha(Math.min(state.confidence, destination.confidence)) }];
    }
    return [{ ...follow(p, state.origin, state.box), alpha: trackedAlpha(state.confidence) }];
  });
}
