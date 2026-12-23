// What a whole hand is doing. `points` are screen pixels; `view` is the same
// hand in metres with x right, y up, and z toward the viewer.
// Measured on photos of real hands, fingertips are this many palms from the
// middle of the palm: open 0.94–1.13, gripping 0.59–0.77, fist 0.28–0.41.
import { palmCenter, pinchPoint, pinchRatio } from './gestures.js';

const PALM = [0, 5, 9, 13, 17];
export const TIPS = [4, 8, 12, 16, 20];
// Where a flat hand presses: heel, knuckle, and along the middle finger.
export const PADS = [0, 9, 10, 12];
export const FLAT = 0.88;
export const FIST = 0.5;

const minus = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map((n) => n / length);
};
const middle = (points) => ({
  x: PALM.reduce((sum, i) => sum + points[i].x, 0) / PALM.length,
  y: PALM.reduce((sum, i) => sum + points[i].y, 0) / PALM.length,
  z: PALM.reduce((sum, i) => sum + points[i].z, 0) / PALM.length,
});

export function readPose({ points, view }) {
  const length = Math.hypot(...minus(view[9], view[0])) || 1;
  const centre = middle(view);
  const normal = unit(cross(minus(view[5], view[0]), minus(view[17], view[0])));
  const away = TIPS.slice(1).map((tip) => Math.hypot(...minus(view[tip], centre)) / length);
  return {
    palm: palmCenter(points),
    pinchAt: pinchPoint(points),
    pinch: pinchRatio(points),
    closed: away.reduce((sum, n) => sum + n, 0) / away.length,
    // The three fingers a neat pinch leaves out.
    spare: (away[1] + away[2] + away[3]) / 3,
    normal,
    along: unit(minus(view[9], view[0])),
    // 1 with the palm toward the camera, 0 with the hand edge-on.
    facing: Math.abs(normal[2]),
    // How far each fingertip is in front of the palm, in palms.
    depths: Object.fromEntries(TIPS.map((tip) => [tip, (view[tip].z - centre.z) / length])),
  };
}
