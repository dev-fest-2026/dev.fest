/** Offline, same-frame ROI proposal from a single grounded target. */
const canonical = (text) => text.trim().toLowerCase().replace(/\s+/g, ' ');

function validPoint(point) {
  return point.every((value) => Number.isFinite(value) && value >= 0 && value <= 1000);
}

export function proposeNativeCrop({ width, height, target, objects, fallback = false }) {
  if (![width, height].every((n) => Number.isInteger(n) && n > 0) || fallback) return null;
  const matches = objects.filter((object) => canonical(object.label) === canonical(target));
  if (matches.length !== 1) return null;
  const { box2d, presence } = matches[0];
  if (presence !== 'PRESENT' || !box2d || box2d.length !== 4 || !validPoint(box2d)) return null;
  const [y0, x0, y1, x1] = box2d;
  if (y1 <= y0 || x1 <= x0) return null;
  // Leave enough context for nearby silkscreen while refusing a crop that is effectively the full frame.
  const sizeX = Math.ceil(Math.max(256, (x1 - x0) * width * 2.6 / 1000));
  const sizeY = Math.ceil(Math.max(256, (y1 - y0) * height * 2.6 / 1000));
  if (sizeX > width * 0.55 || sizeY > height * 0.55) return null;
  return {
    left: Math.min(width - sizeX, Math.max(0, Math.round((x0 + x1) * width / 2000 - sizeX / 2))),
    top: Math.min(height - sizeY, Math.max(0, Math.round((y0 + y1) * height / 2000 - sizeY / 2))),
    width: sizeX,
    height: sizeY,
  };
}

/** Crop-local model points/boxes in [y,x] order, mapped back to the full 0–1000 frame. */
export function toFullFrame(coordinates, crop, width, height) {
  if (!coordinates || ![2, 4].includes(coordinates.length) || !validPoint(coordinates)) return null;
  return coordinates.map((value, i) => Math.round(i % 2
    ? (crop.left + value * crop.width / 1000) * 1000 / width
    : (crop.top + value * crop.height / 1000) * 1000 / height));
}
