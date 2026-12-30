import { proposeNativeCrop } from './vision-roi.mjs';
import {
  decideReferenceCrop,
  registerReference,
  trackReferenceMatches,
} from './reference-roi.mjs';

const canonical = (name) => name.trim().toLowerCase().replace(/\s+/g, ' ');
const equalName = (candidate, target) =>
  canonical(candidate) === canonical(target);
function smallInCurrentFrame(box, width, height, threshold) {
  if (!box || box.length !== 4) return false;
  const [y0, x0, y1, x1] = box;
  const scale = Math.min(1, 640 / width);
  return (
    (Math.min((x1 - x0) * width, (y1 - y0) * height) * scale) / 1000 < threshold
  );
}

/** Decisions are proposals for current visual evidence. Confidence uses explicit schema flags. */
export function planHybridRoi({
  width,
  height,
  target,
  registration,
  current,
  fallback = false,
  blocked = false,
  cropBudget = true,
  smallSidePx = 80,
}) {
  if (blocked)
    return { method: 'uncertain', reason: 'Current view is blocked' };
  const registered = registration?.crop && registration.projectedBox;
  const reference = () => ({
    method: 'reference-crop',
    crop: registration.crop,
    reason: 'Small or unresolved target at a registered footprint',
  });
  if (!current) {
    if (
      cropBudget &&
      registered &&
      smallInCurrentFrame(registration.projectedBox, width, height, smallSidePx)
    )
      return reference();
    return {
      method: 'full-frame',
      reason: 'Use one current full-frame read first',
    };
  }

  // A crop is considered only after a full-frame read. A crop never triggers another refinement.
  if (!cropBudget)
    return {
      method: 'keep-full',
      reason: 'Use current evidence without another look',
    };
  const objects = current.objects.filter((o) => equalName(o.label, target));
  const parts = current.parts.filter(
    (p) => equalName(p.object, target) && equalName(p.part, target),
  );
  const object = objects[0];
  const confident =
    !fallback &&
    current.visibility === 'GOOD' &&
    objects.length === 1 &&
    object.presence === 'PRESENT' &&
    parts.length === 1 &&
    parts[0].sure === true;
  const detected =
    confident &&
    proposeNativeCrop({ width, height, target, objects, fallback });
  if (detected && smallInCurrentFrame(object.box2d, width, height, smallSidePx))
    return {
      method: 'detection-crop',
      crop: detected,
      reason: 'Small, uniquely localized current target',
    };
  if (
    confident &&
    object.box2d &&
    object.box2d[2] > object.box2d[0] &&
    object.box2d[3] > object.box2d[1] &&
    !smallInCurrentFrame(object.box2d, width, height, smallSidePx)
  )
    return { method: 'keep-full', reason: 'Large, uniquely visible target' };
  if (registered) return reference();
  return {
    method: 'keep-full',
    reason: 'No trustworthy crop; keep uncertainty from current evidence',
  };
}

/** An accepted transform is carried only by tracked fresh landmarks, never reused unchanged. */
export function createReferenceSession({
  cv,
  reference,
  annotation,
  target,
  maxGapMs = 300,
  maxAgeMs = 1000,
  register = registerReference,
  track = trackReferenceMatches,
  select = decideReferenceCrop,
}) {
  let prior;
  const selectCrop = (registration, query) =>
    registration.reason
      ? { crop: null, reason: registration.reason }
      : select({
          reference,
          query,
          ...registration,
          board: annotation.board,
          box: annotation.footprints[target],
          boardPoint: annotation.boardPoints?.[target],
          target,
        });
  return {
    advance(query, { sourceId, timestampMs, blocked = false }) {
      if (blocked || !sourceId || !Number.isFinite(timestampMs)) {
        prior = undefined;
        return {
          method: 'unavailable',
          crop: null,
          reason: 'No eligible current frame',
        };
      }
      const gap = timestampMs - (prior?.time ?? -Infinity);
      if (prior?.sourceId === sourceId && gap <= 0) {
        prior = undefined;
        return {
          method: 'unavailable',
          crop: null,
          reason: 'Non-monotonic frame time',
        };
      }
      const canTrack =
        prior &&
        prior.sourceId === sourceId &&
        gap > 0 &&
        gap <= maxGapMs &&
        timestampMs - prior.seedTime <= maxAgeMs &&
        query.width === prior.image.width &&
        query.height === prior.image.height &&
        query.nativeWidth === prior.image.nativeWidth &&
        query.nativeHeight === prior.image.nativeHeight;
      let reuseRejected;
      if (canTrack) {
        const candidate = track(cv, prior.image, query, prior.registration);
        const result = selectCrop(candidate, query);
        if (result.crop) {
          prior = {
            ...prior,
            image: query,
            time: timestampMs,
            registration: candidate,
          };
          return { ...result, method: 'reuse' };
        }
        reuseRejected = result.reason;
      }
      prior = undefined;
      const registration = register(cv, reference, query, annotation);
      const result = selectCrop(registration, query);
      if (result.crop)
        prior = {
          sourceId,
          image: query,
          time: timestampMs,
          seedTime: timestampMs,
          registration,
        };
      return {
        ...result,
        method: result.crop ? 'fresh' : 'unavailable',
        reuseRejected,
      };
    },
  };
}

// One current visual report goes to the existing judge. The reference is never passed as proof.
export async function observeHybrid({ readFull, readCrop, judge, ...inputs }) {
  let decision = planHybridRoi(inputs);
  if (decision.method === 'uncertain')
    return { decision, result: null, visualCalls: 0 };
  let visual,
    visualCalls = 1;
  if (decision.method === 'reference-crop')
    visual = await readCrop(decision.crop);
  else {
    visual = await readFull();
    decision = planHybridRoi({
      ...inputs,
      current: visual.data,
      fallback: visual.fallback,
    });
    if (
      decision.method === 'reference-crop' ||
      decision.method === 'detection-crop'
    ) {
      visualCalls++;
      visual = await readCrop(decision.crop);
    }
  }
  return { decision, visual, visualCalls, result: await judge(visual) };
}
