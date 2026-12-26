// Ghost hands that act out each move on the clay: how a whole hand squeezes it
// again and again, how it draws clay out, how two palms press it, and how a
// closed hand turns it.
import { poseHand } from './model.js';
import { PADS, TIPS } from './pose.js';

const ease = (t) => t * t * (3 - 2 * t);
const between = (t, from, to) => ease(Math.min(1, Math.max(0, (t - from) / (to - from))));

// Each returns the hands to draw at moment `t` (0–1) of its loop, with how
// solid they are. `box` is where the clay is on screen.
const acts = {
  knead(t, box, size) {
    const squeeze = Math.sin(Math.PI * between(t, 0.1, 0.45)) + Math.sin(Math.PI * between(t, 0.5, 0.85));
    return [{ x: box.x, y: box.y + size * 0.2, curl: 0.22 + squeeze * 0.62, thumb: 0.2 + squeeze * 0.6, touch: squeeze > 0.45 }];
  },
  pull(t, box, size) {
    const shut = between(t, 0.12, 0.34) - between(t, 0.82, 0.94);
    const out = between(t, 0.36, 0.78);
    // Sideways as far as there is room, and the rest of the way up.
    const from = Math.min(box.width - size * 1.1, box.right - size * 0.35);
    const across = Math.min(size * 1.15, box.width - size * 1.1 - from);
    const up = Math.max(size * 0.25, Math.sqrt((size * 1.2) ** 2 - across ** 2));
    return [{ x: from + out * across, y: box.y - out * up, curl: 0.12 + shut * 0.6, thumb: shut * 0.8, roll: -0.35 - out * 0.35, touch: shut > 0.6 }];
  },
  squeeze(t, box, size) {
    const press = between(t, 0.15, 0.5) - between(t, 0.72, 0.95);
    const wide = (box.right - box.left) / 2 + size * 0.55;
    const reach = Math.min(wide, box.x - size * 0.4) - press * size * 0.75;
    return [1, -1].map((side) => ({ x: box.x + side * reach, y: box.y + size * 0.1, side, yaw: side * 1.15, roll: side * 0.12, curl: 0.06, touch: press > 0.3, joints: PADS }));
  },
  turn(t, box, size) {
    const shut = between(t, 0.06, 0.2) - between(t, 0.8, 0.92);
    const along = between(t, 0.22, 0.78) - 0.5;
    const wide = Math.min(box.right - box.left, box.width * 0.6);
    return [{ x: box.x + along * wide * 1.1, y: box.bottom + size * 0.75, curl: 0.12 + shut * 0.75, thumb: shut }];
  },
};

export const hasGhost = (move) => move in acts;

export function ghostHands(move, t, box, size) {
  const alpha = Math.min(1, t / 0.08, (1 - t) / 0.08) * 0.9;
  return acts[move](t, box, size).map(({ touch = false, joints = TIPS, ...pose }) => {
    const hand = poseHand({ size, ...pose });
    return { ...hand, alpha, touch, touches: joints.map((joint) => hand.points[joint]) };
  });
}
