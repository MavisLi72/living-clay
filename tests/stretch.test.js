// The whole lump giving way under two hands or a flat one, again and again.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centroid, computeNormals, extents, raycast, volume } from '../clay/geometry.js';
import { knead, press } from '../clay/knead.js';
import { createClayMesh, freshClay } from '../clay/mesh.js';
import { keepWhole, PINCH_REACH } from '../clay/sculpt.js';
import { flatten, stretch } from '../clay/stretch.js';

const LONGEST = 2.2;
const mesh = createClayMesh();
const ball = freshClay(mesh);
const amount = volume(ball, mesh.index);
const normalsOf = (positions) => computeNormals(positions, mesh.index, new Float32Array(positions.length));
const size = (positions) => {
  const { min, max } = extents(positions);
  return max.map((n, i) => n - min[i]);
};
const near = (a, b, slack) => assert.ok(Math.abs(a - b) < slack, `${a} is not ${b}`);
const outermost = (positions, direction) => raycast(positions, mesh.index, direction.map((n) => n * 8), direction.map((n) => -n)).vertex;

// The share of lines straight through the clay that enter it twice before
// leaving, or leave before entering: clay folded into itself or inside out.
function tangled(positions, step = 0.06) {
  const lines = new Map();
  for (let i = 0; i < mesh.index.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => positions.subarray(mesh.index[i + k] * 3, mesh.index[i + k] * 3 + 3));
    const twice = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(twice) < 1e-9) continue;
    const range = (axis) => [Math.ceil(Math.min(a[axis], b[axis], c[axis]) / step), Math.floor(Math.max(a[axis], b[axis], c[axis]) / step)];
    const [[left, right], [low, high]] = [range(0), range(1)];
    for (let gx = left; gx <= right; gx++) for (let gy = low; gy <= high; gy++) {
      const [x, y] = [gx * step + 1e-5, gy * step + 1e-5];
      const u = ((x - a[0]) * (c[1] - a[1]) - (y - a[1]) * (c[0] - a[0])) / twice;
      const v = ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / twice;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const key = `${gx},${gy}`;
      lines.set(key, [...(lines.get(key) ?? []), [a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]), Math.sign(twice)]]);
    }
  }
  const bad = [...lines.values()].filter((crossings) => {
    let inside = 0;
    return crossings.sort((p, q) => q[0] - p[0]).some(([, way]) => ((inside += way), inside < 0 || inside > 1));
  });
  return bad.length / lines.size;
}

// Two hands take hold at opposite ends and move apart, or closer.
function pullApart(shape, angle, distance) {
  const out = [Math.cos(angle), Math.sin(angle), 0];
  const held = [1, -1].map((side) => ({ hand: side, vertex: outermost(shape, out.map((n) => n * side)), radius: 0.5, side }));
  let pulled = shape;
  for (let i = 0; i < 20; i++)
    pulled = keepWhole(mesh, pulled, knead(mesh, pulled, normalsOf, held.map(({ side, ...hold }) => ({ ...hold, move: out.map((n) => (n * side * distance) / 20) }))));
  return pulled;
}

test('the check for tangled clay knows a sound piece from one turned inside out', () => {
  assert.equal(tangled(ball), 0);
  assert.equal(tangled(ball.map((n, i) => (i % 3 ? n : -n))), 1);
});

test('two hands moving apart make all of it longer and slimmer, and nothing is lost', () => {
  const contacts = [1, -1].map((side) => ({ hand: side, vertex: outermost(ball, [side, 0, 0]), radius: 0.5, move: [side * 0.05, 0, 0] }));
  const { positions, contacts: left } = stretch(ball, contacts, LONGEST);
  const [before, after] = [size(ball), size(positions)];
  assert.ok(after[0] > before[0] + 0.05);
  assert.ok(after[1] < before[1] && after[2] < before[2]);
  near(volume(positions, mesh.index), amount, amount * 1e-4);
  // Most of the way is done; the fingers do the little that remains.
  assert.ok(left.every(({ move }) => Math.hypot(...move) < 0.025));
  assert.deepEqual(ball, freshClay(mesh));
});

test('pulling it apart over and over, every which way, never tangles it or makes it endless', () => {
  let shape = ball;
  for (let i = 0; i < 14; i++) shape = pullApart(shape, i * 0.7, 0.5);
  assert.ok(tangled(shape) < 0.01, `${tangled(shape)} is tangled`);
  assert.ok(Math.max(...size(shape)) < 4.7, `${size(shape)}`);
  near(volume(shape, mesh.index), amount, amount * 0.01);
});

test('one hand pushing in makes a dent, not a pancake', () => {
  const vertex = outermost(ball, [0, 0, 1]);
  const contacts = [{ hand: 1, vertex, radius: 0.5, move: [0, 0, -0.05] }];
  assert.equal(stretch(ball, contacts, LONGEST).positions, ball);
});

test('a flat hand spreads the clay where there is least of it, and flat clay resists', () => {
  const slab = Float32Array.from(ball, (n, i) => n * [1, 1.5, 0.7][i % 3]);
  const { positions, give } = flatten(slab, [1, 0, 0], 0.1, LONGEST);
  const [before, after] = [size(slab), size(positions)];
  assert.ok(give > 0.5);
  assert.ok(after[0] < before[0]);
  assert.ok(after[2] / before[2] > after[1] / before[1]);
  near(volume(positions, mesh.index), volume(slab, mesh.index), 1e-3);
  const sheet = Float32Array.from(ball, (n, i) => n * [0.4, 1.6, 1.6][i % 3]);
  const pressed = flatten(sheet, [1, 0, 0], 0.1, LONGEST);
  assert.equal(pressed.give, 0);
  assert.equal(pressed.positions, sheet);
});

test('palms that press from every side, facing any way, never fold the clay over itself', () => {
  let shape = ball;
  for (let turn = 0; turn < 8; turn++) {
    const angle = turn * 0.7;
    for (let i = 0; i < 24; i++) for (const side of [1, -1]) {
      const out = [Math.cos(angle) * side, Math.sin(angle) * side, 0];
      const paddle = { centre: out.map((n) => n * Math.max(0.3, 1.6 - i * 0.06)), normal: out.map((n) => -n), along: [0, 0, 1], length: 0.8, radius: 0.36, share: 0.4 };
      shape = keepWhole(mesh, shape, press(mesh, shape, normalsOf(shape), paddle).positions);
    }
  }
  assert.ok(tangled(shape) < 0.01, `${tangled(shape)} is tangled`);
  assert.ok(Math.max(...size(shape)) < 4.7, `${size(shape)}`);
});

test('hands reshape the clay but do not carry it off', () => {
  const carried = Float32Array.from(ball, (n, i) => n * 0.98 + [0.3, 0.2, -0.1][i % 3]);
  const whole = keepWhole(mesh, ball, carried);
  centroid(whole).forEach((n, i) => near(n, centroid(ball)[i], 1e-5));
  near(volume(whole, mesh.index), amount, amount * 1e-4);
});

test('a single pinch can draw past the whole-hand reach without tearing', () => {
  const vertex = outermost(ball, [1, 0, 0]);
  const grip = { hand: 1, vertex, radius: 0.36, move: [0.04, 0, 0] };
  let shape = ball;
  for (let i = 0; i < 64; i++)
    shape = keepWhole(mesh, shape, knead(mesh, shape, normalsOf, [grip], PINCH_REACH));
  const reach = shape[vertex * 3] - centroid(shape)[0];
  assert.ok(reach > LONGEST && reach < PINCH_REACH, String(reach));
  assert.ok(tangled(shape) < 0.01);
  near(volume(shape, mesh.index), amount, amount * 0.01);
});
