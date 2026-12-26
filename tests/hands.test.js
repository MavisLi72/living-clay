import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isPointing, jointAngle, pinchPoint, pinchRatio } from '../hands/gestures.js';
import { RELAXED, nextPinch } from '../hands/pinch.js';
import { FIST, FLAT, readPose } from '../hands/pose.js';
import { HandTracker } from '../hands/tracker.js';

// An open hand, upright, about 0.3 tall, in camera space.
function hand(x = 0.5, y = 0.5, change = {}) {
  const points = [
    [0, 0.15], [-0.05, 0.1], [-0.08, 0.05], [-0.1, 0], [-0.12, -0.03],
    [-0.04, 0], [-0.045, -0.06], [-0.05, -0.1], [-0.05, -0.14],
    [0, -0.01], [0, -0.07], [0, -0.12], [0, -0.16],
    [0.035, 0], [0.04, -0.06], [0.04, -0.1], [0.04, -0.13],
    [0.07, 0.02], [0.075, -0.03], [0.08, -0.06], [0.08, -0.08],
  ].map(([px, py]) => ({ x: x + px, y: y + py, z: 0 }));
  for (const [i, [px, py]] of Object.entries(change)) points[i] = { x: x + px, y: y + py, z: 0 };
  return { points, world: points };
}
const curled = Object.fromEntries(
  [5, 9, 13, 17].flatMap((base, i) => {
    const x = -0.04 + i * 0.036;
    return [[base + 1, [x, -0.04]], [base + 2, [x, 0]], [base + 3, [x, 0.03]]];
  }),
);
// Every finger but the index folded away, as when pointing or pinching neatly.
const folded = Object.fromEntries(Object.entries(curled).filter(([joint]) => joint > 8));
const wrist = (hands, i = 0) => hands[i].points[0];
const closed = (points) => readPose({ points, view: points }).closed;

test('gestures read an open hand, a pinch, a point, and a fist', () => {
  const open = hand().points;
  assert.ok(pinchRatio(open) > 0.5);
  assert.ok(closed(open) > FLAT);
  assert.equal(isPointing(open), false);
  assert.equal(isPointing(hand(0.5, 0.5, folded).points), true);
  const pinch = hand(0.5, 0.5, { 4: [-0.05, -0.09], 8: [-0.05, -0.1] }).points;
  assert.ok(pinchRatio(pinch) < 0.34);
  assert.ok(Math.abs(pinchPoint(pinch).x - 0.45) < 1e-9);
  assert.ok(closed(hand(0.5, 0.5, curled).points) < FIST);
  assert.equal(jointAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }), 180);
});

test('hands keep their identity when the detector swaps their order', () => {
  const tracker = new HandTracker();
  tracker.update([hand(0.25), hand(0.75)], 0);
  const before = tracker.frame(0, 16);
  tracker.update([hand(0.76), hand(0.26)], 33);
  const after = tracker.frame(33, 16);
  const idNear = (hands, x) => hands.find((h) => Math.abs(h.points[0].x - x) < 0.1).id;
  assert.equal(idNear(after, 0.25), idNear(before, 0.25));
  assert.equal(idNear(after, 0.75), idNear(before, 0.75));
});

test('one missed detection does not lose the hand, a long gap does', () => {
  const tracker = new HandTracker();
  tracker.update([hand()], 0);
  const [{ id }] = tracker.frame(0, 16);
  tracker.update([], 33);
  assert.equal(tracker.frame(40, 16)[0].id, id);
  tracker.update([], 400);
  assert.equal(tracker.frame(400, 16).length, 0);
});

test('a still hand is steadier than the raw signal', () => {
  const tracker = new HandTracker();
  let seed = 7;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.012;
  const [raw, shown] = [[], []];
  for (let i = 0; i < 90; i++) {
    const sample = hand(0.5 + noise(), 0.5);
    tracker.update([sample], i * 33);
    for (let f = 0; f < 2; f++) shown.push(wrist(tracker.frame(i * 33 + f * 16, 16)).x);
    raw.push(sample.points[0].x);
  }
  const jitter = (list) => {
    const steps = list.slice(20).map((n, i) => Math.abs(n - list[i + 19]));
    return steps.reduce((a, b) => a + b) / steps.length;
  };
  assert.ok(jitter(shown) < jitter(raw) * 0.3);
});

test('a moving hand is followed closely and moves on every frame', () => {
  const tracker = new HandTracker();
  const at = (time) => 0.2 + time * 0.0005;
  let last = 0;
  let still = 0;
  for (let frame = 0; frame < 60; frame++) {
    const time = frame * 16.7;
    if (frame % 2 === 0) tracker.update([hand(at(time), 0.5)], time);
    const { x } = wrist(tracker.frame(time, 16.7));
    if (frame > 10 && x <= last) still++;
    last = x;
  }
  assert.equal(still, 0);
  assert.ok(Math.abs(last - at(59 * 16.7)) < 0.025);
});

test('tilting the hand toward the camera does not open a pinch', () => {
  const flat = hand(0.5, 0.5, { 4: [-0.05, -0.09], 8: [-0.05, -0.12] }).points;
  const tilted = flat.map(({ x, y, z }, i) => ([4, 8].includes(i) ? { x, y, z } : { x, y: 0.5 + (y - 0.5) * 0.3, z }));
  assert.ok(pinchRatio(tilted) < pinchRatio(flat) * 2);
});

// Feed a list of [milliseconds, thumb-to-index ratio] through the pinch.
const follow = (samples, from = RELAXED) => samples.reduce((states, [at, ratio]) => [...states, nextPinch(states.at(-1) ?? from, ratio, at)], []);
const steady = (ratio, from, count = 12) => Array.from({ length: count }, (_, i) => [from + i * 17, ratio]);

test('a relaxed hand can pinch, and relaxing lets go', () => {
  const states = follow([...steady(0.42, 0), ...steady(0.12, 300), ...steady(0.42, 600)]);
  assert.equal(states[11].pinched, false);
  assert.equal(states[23].pinched, true);
  assert.equal(states[35].pinched, false);
});

test('a hand that arrives closed presses nothing until it opens', () => {
  assert.equal(follow(steady(0.1, 0)).some(({ pinched }) => pinched), false);
});

test('a brief wobble keeps the grip, and opening fingers stop steering it', () => {
  const held = follow([...steady(0.6, 0), ...steady(0.14, 300)]).at(-1);
  assert.equal(held.easing, false);
  const wobble = follow([[520, 0.4], [537, 0.4], [554, 0.15]], held);
  assert.ok(wobble.every(({ pinched }) => pinched));
  assert.equal(wobble[0].easing, true);
  assert.equal(wobble[2].easing, false);
});

test('a hand that stops dead does not swing past and back', () => {
  const tracker = new HandTracker();
  const at = (time) => 0.3 + 0.2 * Math.min(1, Math.max(0, (time - 1000) / 350));
  const seen = [];
  let shot = 0;
  for (let time = 0; time < 1900; time += 16.7) {
    if (time - 31 >= shot) {
      tracker.update([hand(at(shot), 0.5)], shot);
      shot += 33.3;
    }
    const hands = tracker.frame(time, 16.7);
    if (time > 1350) seen.push(wrist(hands).x - 0.5);
  }
  assert.ok(Math.max(...seen) < 0.006, `swung ${Math.max(...seen)} past`);
  assert.ok(seen.slice(6).every((off) => Math.abs(off) < 0.006));
});

test('one hand reported twice is one hand', () => {
  const tracker = new HandTracker();
  tracker.update([hand(0.5), hand(0.51)], 0);
  assert.equal(tracker.size, 1);
  tracker.update([hand(0.3), hand(0.7)], 33);
  assert.equal(tracker.size, 2);
});

test('a pinch lets go on the measured open frame even during a fast retreat', async (t) => {
  const { HandInput } = await import('../hands/input.js');
  const { HandView } = await import('../hands/view.js');
  const tracker = new HandTracker();
  const view = new HandView();
  const former = globalThis.document;
  globalThis.document = { querySelector: () => null, elementFromPoint: () => null };
  t.after(() => { if (former) globalThis.document = former; else delete globalThis.document; });
  const stage = { screenBox: () => ({}), view: { width: 1000 }, unitsPerPixel: 0.005, push() {}, spin: { set() {} } };
  const studio = { scene: 'shape', stage, clay: {}, startStroke() {}, sound: { touch() {} } };
  const input = new HandInput(studio, { toolOf: () => null, canHold: () => false, grabWheel: () => false, hit: () => ({ vertex: 0 }), release() {} });
  // Isolate gesture capture from mesh deformation.
  input.kneader.update = () => {};
  let now = 0;
  const frame = (sample) => {
    tracker.update([sample], now += 33);
    const [visible] = view.show(tracker.frame(now, 16), 4 / 3, { width: 1000, height: 750 }, 16);
    const [mark] = input.update([visible], now, 0.016);
    return { visible, mark };
  };
  frame(hand());
  const closed = hand(0.5, 0.5, { 4: [-0.05, -0.09], 8: [-0.05, -0.1] });
  for (let i = 0; i < 20; i++) frame(closed);
  assert.equal(input.kneader.busy, true);
  const { visible, mark } = frame(hand(0.51));
  assert.ok(pinchRatio(visible.points) < 0.36, 'displayed fingers have not caught up');
  assert.ok(visible.measuredPinch > 0.36);
  assert.equal(mark.state, 'open');
  assert.equal(input.kneader.busy, false);
});
