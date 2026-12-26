// Turns tracked hands into hands on the window: mirrored, enlarged a little so
// the edges are within reach, and always the same size beside the clay, however
// near or far from the camera someone sits.
import { palmCenter, pinchRatio } from './gestures.js';

const REACH = 1.2;
const HAND = 0.155;
const SIZE_MS = 90;
const MOST_TILT = 2.5;

export function toWindow(points, cameraAspect, { width, height }) {
  const spanX = Math.max(width, height * cameraAspect) * REACH;
  const spanY = spanX / cameraAspect;
  return points.map(({ x, y, z }) => ({
    x: width / 2 + (0.5 - x) * spanX,
    y: height / 2 + (y - 0.5) * spanY,
    z,
  }));
}

export const handSize = ({ width, height }) => Math.min(width, height) * HAND;

const palmSize = (points, deep = 0) => {
  const span = (a, b) => Math.hypot(points[a].x - points[b].x, points[a].y - points[b].y, (points[a].z - points[b].z) * deep);
  return Math.max(span(0, 9), span(5, 17) * 1.2);
};
// The palm's size in the picture if it faced the camera squarely, so that
// tilting a hand does not look like moving it away.
function squareOn(wide, world) {
  const seen = palmSize(world);
  const tilt = seen > 0 ? Math.min(MOST_TILT, palmSize(world, 1) / seen) : 1;
  return Math.max(1, palmSize(wide) * tilt);
}

export class HandView {
  #sizes = new Map();

  // Adds `view` (metres, z toward the viewer) and `near`, which grows by 0.1
  // when the hand comes about a tenth closer to the camera.
  show(hands, cameraAspect, window, elapsed) {
    const ease = 1 - Math.exp(-elapsed / SIZE_MS);
    const sizes = new Map();
    const shown = hands.map(({ id, points, measured, world }) => {
      const wide = toWindow(points, cameraAspect, window);
      const size = squareOn(wide, world);
      const before = this.#sizes.get(id) ?? size;
      const smooth = before + (size - before) * ease;
      sizes.set(id, smooth);
      const palm = palmCenter(wide);
      const fit = handSize(window) / smooth;
      return {
        id,
        measuredPinch: measured && pinchRatio(measured, cameraAspect),
        points: wide.map(({ x, y, z }) => ({ x: palm.x + (x - palm.x) * fit, y: palm.y + (y - palm.y) * fit, z })),
        view: world.map(({ x, y, z }) => ({ x: -x, y: -y, z })),
        near: Math.log(smooth),
        size: handSize(window),
      };
    });
    this.#sizes = sizes;
    return shown;
  }
}
