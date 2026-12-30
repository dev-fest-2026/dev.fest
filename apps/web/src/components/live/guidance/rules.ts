/**
 * Guidance rules (docs/spatial-guidance, Phase 4): which graphics to show for an observation. Pure;
 * task-agnostic (it only sees a target name, a box, a point, a motion and a goal).
 *
 * - Not started / in progress: the target part, highlighted, with the movement it needs — but only
 *   once two looks agree on the part (Phase 1: a wrong part is worse than none). Until then, the
 *   step's objects as before.
 * - Ready: the objects in green and "press Check my step". Approval stays with /verify.
 * - Unsure: no spatial graphics, only what to show the camera.
 * - Mistake (already confirmed by decide()): the wrong part in red with the movement that fixes it;
 *   the objects as before when the mistake has no location. Once corrected, the phase changes and
 *   the red graphics go with it.
 */
import type { GuideMotion, ObservationResult, SpatialPart } from '@guidelens/shared';
import type { GridBox, GridPoint, Primitive, Scene } from './scene';


export type Guide = SpatialPart;

/** The anchor id of the guide's target part (highlight anchors use the object label). */
export const TARGET_ANCHOR = 'guide:target';
/** The anchor id of a mistake's wrong part. */
export const MISTAKE_ANCHOR = 'mistake:part';
/** Two looks agree on the part when they name it alike and point within this distance (0–1000 grid). */
export const AGREE_DISTANCE = 150;

const VERB: Record<GuideMotion, string> = {
  RAISE: 'raise',
  LOWER: 'lower',
  MOVE: 'move',
  PUSH: 'push',
  PULL: 'pull',
  PRESS: 'press',
  ROTATE_CW: 'turn clockwise',
  ROTATE_CCW: 'turn anticlockwise',
  NONE: '',
};
const LINEAR: GuideMotion[] = ['RAISE', 'LOWER', 'MOVE', 'PUSH', 'PULL'];

export function agrees(a: Guide | null | undefined, b: Guide | null | undefined): boolean {
  if (!a || !b) return false;
  const same = a.target.trim().toLowerCase() === b.target.trim().toLowerCase();
  return same && Math.hypot(a.point[0] - b.point[0], a.point[1] - b.point[1]) <= AGREE_DISTANCE;
}

/** A part and its movement, in one tone, tied to one anchor: used for the next action and for a fix. */
function partPrimitives(g: SpatialPart, tone: Primitive['tone'], anchor: string, destinations: ReturnType<typeof objectAnchors>): Primitive[] {
  const [y0, x0, y1, x1] = g.box2d;
  const verb = VERB[g.motion];
  const label = verb ? `${g.target}: ${verb}` : g.target;
  const out: Primitive[] = [{ kind: 'region', box: g.box2d, tone, label, anchor }];
  // Without a goal, raise/lower still have an obvious direction: about one box height up or down.
  const goal: GridPoint | null =
    g.goal ?? (g.motion === 'RAISE' ? [g.point[0] - (y1 - y0), g.point[1]] : g.motion === 'LOWER' ? [g.point[0] + (y1 - y0), g.point[1]] : null);
  if (LINEAR.includes(g.motion) && goal) {
    if (!g.goal) {
      out.push({ kind: 'arrow', from: g.point, to: goal, tone, anchor });
    } else {
      const contains = ([y0, x0, y1, x1]: GridBox, [y, x]: GridPoint) => y > y0 && y < y1 && x > x0 && x < x1;
      const matches = destinations.filter(({ box2d }) => contains(box2d, goal) && !contains(box2d, g.point));
      // An explicit destination needs independent current support. A board containing both
      // endpoints cannot act as evidence that a separately moved part and its site move together.
      if (matches.length === 1) {
        out.push({ kind: 'arrow', from: g.point, to: goal, tone, anchor, destinationAnchor: matches[0]!.id });
      }
    }
  }
  else if (g.motion === 'ROTATE_CW' || g.motion === 'ROTATE_CCW') {
    const radius = Math.min(120, Math.max(25, (x1 - x0) / 2));
    out.push({ kind: 'rotate', at: g.point, radius, clockwise: g.motion === 'ROTATE_CW', tone, anchor });
  } else if (g.motion === 'PRESS') out.push({ kind: 'marker', at: g.point, tone, anchor });
  return out;
}

/**
 * Whether the guide may be drawn now. Confirmed (two looks agree) always; after one look only when
 * the part cannot be confused with a similar neighbour (certainty CLEAR) and the tracker is
 * following it, so the graphic sits on the part and disappears with it. Similar parts side by side
 * (fingers, a row of screws) keep the two-look rule; a quick follow-up look confirms them (heartbeat).
 */
export function guideShown(guide: ObservationResult['guide'], confirmed: boolean, targetTracked: boolean): boolean {
  return !!guide && (confirmed || (guide.certainty === 'CLEAR' && targetTracked));
}

/** Labels are display text. Each box needs its own ID within the observation. */
export function objectAnchors(highlights: ObservationResult['highlights']) {
  return highlights.flatMap(({ label, box2d }, index) =>
    box2d.length === 4 ? [{ id: `object:${index}`, label, box2d: box2d as GridBox }] : [],
  );
}

/** What to draw for one observation; `showGuide` = guideShown(...) for its guide. */
export function guidanceScene(obs: ObservationResult, showGuide: boolean): Scene {
  const objects = (tone: Primitive['tone']): Scene => objectAnchors(obs.highlights).map(({ id, label, box2d }) =>
    ({ kind: 'region', box: box2d, tone, label, anchor: id }),
  );
  switch (obs.phase) {
    case 'READY_TO_VERIFY':
      return [...objects('success'), { kind: 'badge', text: 'Looks done: press "Check my step"', tone: 'success' }];
    case 'UNCERTAIN':
      return [{ kind: 'badge', text: obs.message ?? 'Show the work area clearly to the camera', tone: 'caution' }];
    case 'MISTAKE':
      return obs.mistake?.where ? partPrimitives(obs.mistake.where, 'wrong', MISTAKE_ANCHOR, objectAnchors(obs.highlights)) : objects('guide');
    default:
      return obs.guide && showGuide ? partPrimitives(obs.guide, 'guide', TARGET_ANCHOR, objectAnchors(obs.highlights)) : objects('guide');
  }
}

/**
 * Ties primitives to anchors only where one is tracked; the others become static, and a static
 * graphic is shown only while the picture still matches the analysed frame. Badges always show.
 */
/**
 * The object a small part sits in (its centre inside the object's box), smallest first, so the part
 * can be followed through it (anchors.ts seedWithin). null when the part is the object itself or lies
 * in none of them.
 */
export function parentFor(part: GridBox, objects: { label: string; box2d: GridBox }[]): string | null {
  const area = (b: GridBox) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
  const cy = (part[0] + part[2]) / 2;
  const cx = (part[1] + part[3]) / 2;
  const holders = objects
    .filter((o) => cy >= o.box2d[0] && cy <= o.box2d[2] && cx >= o.box2d[1] && cx <= o.box2d[3] && area(part) < 0.8 * area(o.box2d))
    .sort((a, b) => area(a.box2d) - area(b.box2d));
  return holders[0]?.label ?? null;
}

export function placeScene(scene: Scene, tracked: (anchor: string) => boolean, pictureMatches: boolean): Scene {
  return scene.flatMap((p): Primitive[] => {
    if (p.kind === 'badge') return [p];
    if (p.kind === 'arrow' && p.destinationAnchor) {
      return p.anchor && tracked(p.anchor) && tracked(p.destinationAnchor) ? [p] : [];
    }
    if (p.anchor && tracked(p.anchor)) return [p];
    return pictureMatches ? [{ ...p, anchor: undefined }] : [];
  });
}
