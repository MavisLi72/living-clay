// Whole hands: what they are doing, when they hold on, and what two of them share.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ghostHands, hasGhost } from '../hands/ghost.js';
import { RELAXED, nextGrip } from '../hands/grip.js';
import { squeezing, takeUp } from '../hands/hold.js';
import { poseHand } from '../hands/model.js';
import { FIST, FLAT, readPose } from '../hands/pose.js';
import { APART, together } from '../hands/together.js';
import { HandView, handSize } from '../hands/view.js';

const read = (pose) => readPose(poseHand({ x: 400, y: 300, size: 120, ...pose }));
const FRAME = 1000 / 60;

test('the model hand reads like the hands in photographs', () => {
  const within = (value, low, high) => assert.ok(value >= low && value <= high, `${value} is not in ${low}–${high}`);
  within(read({ curl: 0.05 }).closed, 0.94, 1.19);
  within(read({ curl: 0.68 }).closed, 0.59, 0.77);
  within(read({ curl: 1 }).closed, 0.28, 0.41);
  within(read({ curl: 0.05 }).facing, 0.64, 1);
  within(read({ curl: 0.05, yaw: 1.3 }).facing, 0, 0.47);
});

test('a hand reads the same on either side and however it is turned in the picture', () => {
  const { closed } = read({ curl: 0.5 });
  for (const pose of [{ side: -1 }, { roll: 1.2 }, { roll: -2, side: -1 }]) assert.ok(Math.abs(read({ curl: 0.5, ...pose }).closed - closed) < 1e-9);
  const { palm } = read({ curl: 0.5 });
  assert.ok(Math.hypot(palm.x - 400, palm.y - 300) < 8);
});

// Play [curl, milliseconds] stretches through the grip and list its kinds.
function play(stretches, reading = {}) {
  let state = RELAXED;
  let now = 0;
  return stretches.map(([curl, time]) => {
    for (const end = now + time; now < end; now += FRAME) state = nextGrip(state, { ...read({ curl }), ...reading }, now);
    return state.kind;
  });
}

test('a closing hand takes hold, and relaxing it is enough to let go', () => {
  assert.deepEqual(play([[0.1, 200], [0.7, 200], [0.35, 200]]), [null, 'hand', null]);
  assert.deepEqual(play([[0.1, 200], [0.95, 200], [0.3, 200]]), [null, 'hand', null]);
});

test('squeezing and loosening inside one grip never drops the clay', () => {
  assert.deepEqual(play([[0.1, 200], [0.6, 150], [0.9, 300], [0.62, 300], [0.95, 300], [0.6, 300]]).slice(1), Array(5).fill('hand'));
});

test('one misread moment does not open the hand', () => {
  assert.equal(play([[0.1, 200], [0.7, 200], [0.1, 40], [0.7, 100]]).at(-1), 'hand');
});

test('a hand that arrives closed holds nothing until it has opened', () => {
  assert.deepEqual(play([[0.8, 500], [0.1, 200], [0.8, 200]]), [null, null, 'hand']);
});

test('a neat pinch acts at once, but fingers closing together are given time to become a grip', () => {
  const open = nextGrip(RELAXED, { closed: 1.05, pinch: 0.6, spare: 1.05 }, 0);
  const follow = (reading, until) => {
    let state = open;
    for (let now = FRAME; now < until; now += FRAME) state = nextGrip(state, reading, now);
    return state.kind;
  };
  assert.equal(follow({ closed: 1, pinch: 0.1, spare: 1.04 }, 60), 'pinch');
  assert.equal(follow({ closed: 0.88, pinch: 0.1, spare: 0.86 }, 100), null);
  assert.equal(follow({ closed: 0.88, pinch: 0.1, spare: 0.86 }, 260), 'pinch');
});

test('a pointing finger is not a grip, and raising one lets go', () => {
  const pointing = [0, 1, 1, 1];
  assert.ok(read({ curl: pointing }).closed < FLAT);
  assert.equal(play([[0.1, 200], [pointing, 300]], { pointing: true }).at(-1), null);
  const held = { ...RELAXED, kind: 'hand', armed: true, tightest: 0.35 };
  const reading = { ...read({ curl: pointing }), pointing: true };
  assert.equal(nextGrip(nextGrip(held, reading, 1000), reading, 1100).kind, null);
});

// Two hands moving for a second, with a tremble; returns all they shared.
function share(moveA, moveB, tremble = 0.002) {
  let seed = 11;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2 * tremble;
  let pair = APART;
  const total = { x: 0, y: 0, roll: 0, nearing: 0 };
  for (let i = 0; i < 60; i++) {
    pair = together(pair, moveA.map((n) => n / 60 + noise()), moveB.map((n) => n / 60 + noise()), [1.4, 0], 1 / 60);
    for (const key of Object.keys(total)) total[key] += pair[key];
  }
  return total;
}

test('two hands moving alike turn the clay with nearly all of their movement', () => {
  const across = share([0.6, 0], [0.6, 0]);
  assert.ok(across.x > 0.54 && Math.abs(across.y) < 0.03 && Math.abs(across.roll) < 0.05, JSON.stringify(across));
  assert.ok(share([0, -0.6], [0, -0.6]).y < -0.54);
});

test('two hands circling each other roll it', () => {
  const { x, y, roll } = share([0, -0.5], [0, 0.5]);
  assert.ok(roll > 0.6 && roll < 0.8, `rolled ${roll}`);
  assert.ok(Math.hypot(x, y) < 0.05);
});

test('pulling apart, pressing together, or one hand working alone turns nothing', () => {
  for (const [a, b] of [[[-0.6, 0], [0.6, 0]], [[0.4, 0], [-0.4, 0]], [[0, 0], [0.6, 0.3]]]) {
    const { x, y, roll } = share(a, b);
    assert.ok(Math.hypot(x, y) < 0.06 && Math.abs(roll) < 0.08, JSON.stringify({ x, y, roll }));
  }
  assert.ok(share([0.4, 0], [-0.4, 0]).nearing > 0.7);
});

const camera = (scale) => {
  const { points, view } = poseHand({ x: 0, y: 0, size: 1, curl: 0.1 });
  return { id: 1, points: points.map(({ x, y }) => ({ x: 0.5 - x * 0.1 * scale, y: 0.5 + (y * 0.1 * scale * 4) / 3, z: 0 })), world: view.map(({ x, y, z }) => ({ x: -x, y: -y, z })) };
};

test('hands are one size on screen however near they are, and leaning in shows as nearness', () => {
  const window = { width: 1280, height: 800 };
  const look = (scale) => new HandView().show([camera(scale)], 4 / 3, window, 16)[0];
  const [far, near] = [look(1), look(2)];
  const palm = ({ points }) => Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y);
  assert.ok(Math.abs(palm(far) - palm(near)) < 1);
  assert.ok(Math.abs(palm(far) / handSize(window) - 1) < 0.1);
  assert.ok(Math.abs(near.near - far.near - Math.log(2)) < 0.01);
  assert.ok(readPose(far).closed > FLAT);
  assert.ok(readPose(far).closed > FIST);
});

test('tilting a hand back or sideways is not leaning in or away', () => {
  const window = { width: 1280, height: 800 };
  const look = (turn) => {
    const { points, view } = poseHand({ x: 0, y: 0, size: 1, curl: 0.65, ...turn });
    const seen = { id: 1, points: points.map(({ x, y }) => ({ x: 0.5 - x * 0.1, y: 0.5 + (y * 0.4) / 3, z: 0 })), world: view.map(({ x, y, z }) => ({ x: -x, y: -y, z })) };
    return new HandView().show([seen], 4 / 3, window, 16)[0].near;
  };
  const square = look({});
  for (const turn of [{ pitch: 0.6 }, { pitch: -0.6 }, { yaw: 0.8 }]) assert.ok(Math.abs(look(turn) - square) < 0.05, `${JSON.stringify(turn)} moved it ${look(turn) - square}`);
});

test('pulling can be copied from the ghost hand in a narrow window too', () => {
  const box = { x: 195, y: 400, left: 45, right: 345, top: 250, bottom: 550, width: 390, height: 844 };
  const [from, to] = [0.36, 0.78].map((t) => readPose(ghostHands('pull', t, box, 60)[0]).palm);
  assert.ok(Math.hypot(to.x - from.x, to.y - from.y) > 50);
});

test('the ghost hands start open, close on the clay or press it, and stay in the picture', () => {
  const box = { x: 640, y: 380, left: 440, right: 840, top: 180, bottom: 560, width: 1280, height: 800 };
  for (const move of ['knead', 'pull', 'squeeze', 'turn']) {
    assert.ok(hasGhost(move));
    const frames = Array.from({ length: 21 }, (_, i) => ghostHands(move, i / 20, box, 120));
    assert.equal(frames[0].length, move === 'squeeze' ? 2 : 1);
    assert.ok(frames.some((hands) => hands.some(({ touch }) => touch)) || move === 'turn');
    for (const hand of frames.flat()) {
      const { palm } = readPose(hand);
      assert.ok(palm.x > 0 && palm.x < box.width && palm.y > 0 && palm.y < box.height + 120);
    }
  }
  assert.equal(hasGhost('paint'), false);
});

// How a hold changes while the hand goes through these tightnesses, one a frame.
const squeezeThrough = (values) => values.reduce(
  (states, closed) => [...states, squeezing(states.at(-1), { closed, pinch: 1 }, 1 / 60)],
  [takeUp('hand', { closed: values[0], pinch: 1 })],
).slice(1);
const ramp = (from, to, steps) => Array.from({ length: steps }, (_, i) => from + ((to - from) * (i + 1)) / steps);

test('every new squeeze of a kneading hand is noticed once, and opening fingers slide', () => {
  const cycle = [...ramp(0.7, 0.35, 12), ...ramp(0.35, 0.7, 12)];
  const states = squeezeThrough([...cycle, ...cycle, ...cycle]);
  assert.equal(states.filter(({ again }) => again).length, 2);
  assert.equal(states.filter(({ squeezed }) => squeezed).length, 3);
  assert.ok(states[8].firm > 0.95);
  assert.ok(states[22].firm < 0.2);
});

test('a gentle squeeze counts as one', () => {
  const gentle = squeezeThrough([...ramp(0.75, 0.68, 6), ...Array(20).fill(0.68), ...ramp(0.68, 1, 8)]);
  assert.equal(gentle.filter(({ squeezed }) => squeezed).length, 1);
});

test('a hand that settles into a looser hold keeps hold, and a tremble is no squeeze', () => {
  const loose = squeezeThrough([...ramp(0.7, 0.4, 10), ...ramp(0.4, 0.62, 8), ...Array(90).fill(0.62)]);
  assert.ok(loose.at(-1).firm > 0.9);
  const trembling = squeezeThrough(Array.from({ length: 120 }, (_, i) => 0.6 + Math.sin(i * 1.7) * 0.03));
  assert.ok(trembling.every(({ again, firm }) => !again && firm > 0.9));
  // Closing over the clay was a squeeze. Trembling afterwards is not another.
  assert.ok(trembling.filter(({ squeezed }) => squeezed).length <= 1);
});
