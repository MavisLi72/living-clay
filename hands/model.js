// A jointed hand, for the ghost that shows each move and for trying gestures
// without a camera. Lengths are in palms (wrist to middle knuckle); x points
// right, y up, and z toward the viewer. At rest it stands upright, palm away.
const PALM_METRES = 0.095;
const KNUCKLES = [[-0.27, 0.93], [-0.04, 1], [0.17, 0.94], [0.36, 0.82]];
const BONES = [[0.44, 0.27, 0.22], [0.48, 0.31, 0.23], [0.44, 0.29, 0.23], [0.35, 0.21, 0.2]];
const BEND = [78, 100, 62].map((degrees) => (degrees * Math.PI) / 180);
const THUMB_OPEN = [[-0.24, 0.22, 0], [-0.52, 0.48, -0.03], [-0.7, 0.76, -0.06], [-0.82, 1, -0.08]];
const THUMB_SHUT = [[-0.24, 0.24, -0.06], [-0.4, 0.55, -0.24], [-0.22, 0.78, -0.4], [0, 0.82, -0.44]];
const mix = (a, b, t) => a.map((n, i) => n + (b[i] - n) * t);

// `curl` 0 is flat, 1 a fist: one number, or one for each finger.
export function jointsOf({ curl = 0, thumb = null, spread = 0.12 } = {}) {
  const curls = Array.isArray(curl) ? curl : [curl, curl, curl, curl];
  const shut = thumb ?? curls[0];
  const joints = [[0, 0, 0], ...THUMB_OPEN.map((open, i) => mix(open, THUMB_SHUT[i], shut))];
  KNUCKLES.forEach(([x, y], finger) => {
    const fan = (finger - 1.4) * spread * (1 - curls[finger] * 0.8);
    let at = [x, y, 0];
    let bend = 0;
    joints.push(at);
    BONES[finger].forEach((bone, i) => {
      bend += BEND[i] * curls[finger];
      at = [at[0] + Math.sin(fan) * Math.cos(bend) * bone, at[1] + Math.cos(fan) * Math.cos(bend) * bone, at[2] - Math.sin(bend) * bone];
      joints.push(at);
    });
  });
  return joints;
}

// Turned by `roll` in the picture, then `yaw` and `pitch` away from it.
function turn([x, y, z], { roll = 0, yaw = 0, pitch = 0 }) {
  const [rx, ry] = [x * Math.cos(roll) - y * Math.sin(roll), x * Math.sin(roll) + y * Math.cos(roll)];
  const [yx, yz] = [rx * Math.cos(yaw) + z * Math.sin(yaw), z * Math.cos(yaw) - rx * Math.sin(yaw)];
  return [yx, ry * Math.cos(pitch) - yz * Math.sin(pitch), ry * Math.sin(pitch) + yz * Math.cos(pitch)];
}

// The hand with its palm at (x, y) on screen, `size` pixels from wrist to
// middle knuckle. `side` -1 is the other hand. Order matches the detector's.
export function poseHand({ x, y, size, side = 1, ...pose }) {
  const joints = jointsOf(pose).map(([jx, jy, jz]) => turn([jx * side, jy - 0.72, jz], pose));
  return {
    points: joints.map(([jx, jy, jz]) => ({ x: x + jx * size, y: y - jy * size, z: jz })),
    view: joints.map(([jx, jy, jz]) => ({ x: jx * PALM_METRES, y: jy * PALM_METRES, z: jz * PALM_METRES })),
  };
}
