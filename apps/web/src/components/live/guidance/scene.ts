/**
 * Guidance scene: what to draw over the camera view (docs/spatial-guidance, Phase 2). A small,
 * task-agnostic vocabulary: a region to look at, a point on a part, a movement from one place to
 * another, a rotation, and a status badge. Nothing here knows about fingers, screws or furniture;
 * the guidance rules (Phase 4–5) choose primitives from the step and the observation.
 *
 * Coordinates are Gemini's: [y, x] on a 0–1000 grid of the frame the camera produced, never
 * mirrored. layout.ts maps them onto the preview, mirrored or not. Drawing never approves or
 * advances anything: it only shows what perception already said.
 */
export type GridPoint = [y: number, x: number];
export type GridBox = [ymin: number, xmin: number, ymax: number, xmax: number];

/** guide: what to do · wrong: what is wrong · success: done · caution: unsure / can't see. */
export type Tone = 'guide' | 'wrong' | 'success' | 'caution';

/**
 * `anchor` names a tracked part (anchors.ts): the primitive then moves with that part and is hidden
 * while the part is lost. Without it the primitive stays where it was placed.
 */
interface Placed {
  tone: Tone;
  label?: string;
  anchor?: string;
  /** Opacity 0–1 (default 1): a tracked graphic fades as its tracking weakens, before it is dropped. */
  alpha?: number;
}

export type Primitive =
  | ({ kind: 'region'; box: GridBox } & Placed)
  | ({ kind: 'marker'; at: GridPoint } & Placed)
  | ({ kind: 'arrow'; from: GridPoint; to: GridPoint; destinationAnchor?: string } & Placed)
  | ({ kind: 'rotate'; at: GridPoint; radius: number; clockwise: boolean } & Placed)
  /** Not attached to a place: a status line at the top of the view. */
  | { kind: 'badge'; text: string; tone: Tone };

export type Scene = Primitive[];

/**
 * Today's perception output (required objects with boxes) as a scene: one region per object, tied to
 * the anchor of the same label when `anchored` says one is being tracked.
 */
export function highlightsScene(
  highlights: { label: string; box2d: number[] }[],
  tone: Tone = 'guide',
  anchored: (label: string) => boolean = () => false,
): Scene {
  return highlights.flatMap(({ label, box2d }) =>
    box2d.length === 4
      ? [{ kind: 'region' as const, box: box2d as GridBox, tone, label, ...(anchored(label) ? { anchor: label } : {}) }]
      : [],
  );
}
