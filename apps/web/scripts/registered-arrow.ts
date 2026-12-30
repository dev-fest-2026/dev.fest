import type { AnchorTracker } from '../src/components/live/guidance/anchors';
import { resolveScene } from '../src/components/live/guidance/layout';
import type { GridBox, GridPoint, Primitive } from '../src/components/live/guidance/scene';

type SourceTracker = Pick<AnchorTracker, 'get' | 'canPlace' | 'clearViewPrompt'>;
type RegisteredDestination = { timestampMs: number; projectedBox: GridBox; projectedPoint: GridPoint };
type Arrow = Extract<Primitive, { kind: 'arrow' }>;

const destinationId = 'reference:destination';

/** Feed independently registered, current-frame geometry to the same two-anchor renderer. */
export function resolveRegisteredArrow(
  source: SourceTracker,
  sourceId: string,
  point: GridPoint,
  capturedAt: number,
  frameAt: number,
  destination: RegisteredDestination | null,
): Arrow | null {
  if (!destination || destination.timestampMs !== frameAt) return null;
  const endpoint = destination.projectedPoint;
  if (!endpoint || !endpoint.every((v) => Number.isFinite(v) && v >= 0 && v <= 1000)) return null;
  const box = destination.projectedBox;
  const [y0, x0, y1, x1] = box;
  if (!box.every(Number.isFinite) || y0 < 0 || x0 < 0 || y1 > 1000 || x1 > 1000 ||
      y1 <= y0 || x1 <= x0) return null;
  const scene = resolveScene(
    [{ kind: 'arrow', from: point, to: endpoint, tone: 'guide', anchor: sourceId, destinationAnchor: destinationId }],
    {
      get: (id) => id === destinationId ? { box, origin: box, confidence: 1 } : source.get(id),
      canPlace: (now, at) => source.canPlace(now, at),
      clearViewPrompt: source.clearViewPrompt,
    },
    frameAt,
    capturedAt,
  );
  const arrow = scene[0];
  return arrow?.kind === 'arrow' ? arrow : null;
}
