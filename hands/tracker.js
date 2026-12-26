// Turns a camera's 20–30 noisy, late detections per second into hands that move
// on every animation frame: keeps identities, filters jitter, and rides out the
// odd missed detection so a grip is not dropped.
import { palmCenter } from './gestures.js';

const GRACE_MS = 300;
const REACH = 0.35;
const SAME_HAND = 0.45;
const FOLLOW_MS = 30;
const MAX_LEAD_MS = 60;
const STEADY_HZ = 3;
const QUICKER = 10;
const SPEED_HZ = 12;
const SHAPE_HZ = 5;

const smoothing = (cutoff, seconds) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / seconds);
};

// Speed to look ahead with: the lower of the smoothed and the newest reading,
// and none once they disagree. A hand that stops is then not flung past itself.
const cautious = (smoothed, newest) =>
  smoothed * newest <= 0 ? 0 : Math.sign(newest) * Math.min(Math.abs(smoothed), Math.abs(newest));

// The hand moves as one, so its speed is read from the palm, where noise
// averages out, and every point is smoothed by the same amount.
function nextMotion(known, palm, seconds) {
  if (!known) return { smooth: { x: 0, y: 0 }, lead: { x: 0, y: 0 } };
  const ease = smoothing(SPEED_HZ, seconds);
  const read = (axis) => {
    const newest = (palm[axis] - known.palm[axis]) / seconds;
    const smooth = known.motion.smooth[axis] + ease * (newest - known.motion.smooth[axis]);
    return { smooth, lead: cautious(smooth, newest) };
  };
  const [x, y] = [read('x'), read('y')];
  return { smooth: { x: x.smooth, y: y.smooth }, lead: { x: x.lead, y: y.lead } };
}

function nextTarget(known, points, { lead }, seconds) {
  if (!known) return points.map(({ x, y, z }) => ({ x, y, z }));
  const share = smoothing(STEADY_HZ + QUICKER * Math.hypot(lead.x, lead.y), seconds);
  return points.map(({ x, y, z }, i) => {
    const from = known.target[i];
    return { x: from.x + (x - from.x) * share, y: from.y + (y - from.y) * share, z };
  });
}

// Depths are guesses that flicker, so the hand's own shape is smoothed too.
function nextShape(known, world, seconds) {
  if (!known) return world;
  const share = smoothing(SHAPE_HZ, seconds);
  return world.map((point, i) => {
    const from = known.world[i];
    return { x: from.x + (point.x - from.x) * share, y: from.y + (point.y - from.y) * share, z: from.z + (point.z - from.z) * share };
  });
}

// The detector sometimes reports one hand twice.
function distinct(detections) {
  return detections
    .map((detection) => {
      const { points } = detection;
      const size = Math.hypot(points[0].x - points[9].x, points[0].y - points[9].y);
      return { ...detection, palm: palmCenter(points), size };
    })
    .filter(({ palm, size }, i, all) =>
      !all.slice(0, i).some((other) => Math.hypot(palm.x - other.palm.x, palm.y - other.palm.y) < size * SAME_HAND));
}

export class HandTracker {
  #hands = [];
  #nextId = 1;

  get size() {
    return this.#hands.length;
  }

  clear() {
    this.#hands = [];
  }

  // `detections`: [{ points, world }] with points in 0–1 camera space.
  update(reported, time) {
    const detections = distinct(reported);
    const free = new Set(this.#hands);
    const pairs = detections
      .flatMap((detection) => {
        const { palm } = detection;
        return this.#hands.map((hand) => ({
          detection,
          hand,
          distance: Math.hypot(palm.x - hand.palm.x, palm.y - hand.palm.y),
        }));
      })
      .filter(({ distance }) => distance < REACH)
      .sort((a, b) => a.distance - b.distance);

    const matches = new Map();
    for (const { detection, hand } of pairs) {
      if (matches.has(detection) || !free.has(hand)) continue;
      matches.set(detection, hand);
      free.delete(hand);
    }

    const seen = detections.map((detection) => {
      const known = matches.get(detection);
      const seconds = known ? Math.max(0.008, (time - known.time) / 1000) : 0;
      const motion = nextMotion(known, detection.palm, seconds);
      return {
        id: known?.id ?? `hand-${this.#nextId++}`,
        time,
        // Keep the latest sample for release. Drawing and dragging still use shown.
        measured: detection.points,
        palm: detection.palm,
        motion,
        world: nextShape(known, detection.world, seconds),
        target: nextTarget(known, detection.points, motion, seconds),
        shown: known?.shown ?? detection.points.map(({ x, y, z }) => ({ x, y, z })),
      };
    });
    const missing = [...free].filter((hand) => time - hand.time < GRACE_MS);
    this.#hands = [...seen, ...missing];
  }

  // Positions for this animation frame, eased toward a slightly predicted target.
  frame(time, elapsed) {
    const ease = 1 - Math.exp(-elapsed / FOLLOW_MS);
    this.#hands = this.#hands
      .filter((hand) => time - hand.time < GRACE_MS * 3)
      .map((hand) => {
        const lead = Math.min(MAX_LEAD_MS, Math.max(0, time - hand.time)) / 1000;
        return {
          ...hand,
          shown: hand.shown.map((from, i) => {
            const to = hand.target[i];
            return {
              x: from.x + (to.x + hand.motion.lead.x * lead - from.x) * ease,
              y: from.y + (to.y + hand.motion.lead.y * lead - from.y) * ease,
              z: to.z,
            };
          }),
        };
      });
    return this.#hands.map(({ id, shown, measured, world }) => ({ id, points: shown, measured, world }));
  }
}
