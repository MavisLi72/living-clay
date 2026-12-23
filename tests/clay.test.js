import assert from 'node:assert/strict';
import { test } from 'node:test';
import { centroid, computeNormals, dot, at, extents, raycast, sampleAt, volume } from '../clay/geometry.js';
import { BRUSH_RADIUS, dabOpacity, dabReach, firedPalette, glazeColors, makeDab, validDab } from '../clay/glaze.js';
import { createClayMesh, freshClay } from '../clay/mesh.js';
import { keepVolume, pull, takeHold } from '../clay/sculpt.js';

const mesh = createClayMesh(16);
const ball = freshClay(mesh);
const normalsOf = (positions) =>
  computeNormals(positions, mesh.index, new Float32Array(positions.length));
const front = (positions, x = 0, y = 0) =>
  raycast(positions, mesh.index, [x, y, 6], [0, 0, -1]);
const near = (actual, expected, tolerance) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is not within ${tolerance} of ${expected}`);

function drag(positions, vertex, movement, steps) {
  const hold = takeHold(mesh, positions, vertex);
  let shape = positions;
  for (let i = 0; i < steps; i++) shape = pull(mesh, shape, normalsOf(shape), hold, movement);
  return shape;
}

test('the mesh is one closed, outward-facing surface', () => {
  assert.equal(mesh.count, 10 * 16 ** 2 + 2);
  assert.equal(mesh.index.length / 3, 20 * 16 ** 2);
  assert.ok(volume(mesh.rest, mesh.index) > 4.1);
  const normals = normalsOf(mesh.rest);
  for (let v = 0; v < mesh.count; v++) assert.ok(dot(at(normals, v), at(mesh.rest, v)) > 0.98);
});

test('every vertex has five or six neighbours', () => {
  for (let v = 0; v < mesh.count; v++)
    assert.ok([5, 6].includes(mesh.starts[v + 1] - mesh.starts[v]));
});

test('raycast finds the near side and misses empty space', () => {
  const hit = front(mesh.rest);
  near(hit.point[2], 1, 0.01);
  near(hit.weights.reduce((a, b) => a + b), 1, 1e-6);
  near(sampleAt(mesh.rest, hit)[2], 1, 0.01);
  assert.equal(front(mesh.rest, 2), null);
});

test('pulling moves the clay toward the hand and never edits the old shape', () => {
  const before = new Float32Array(ball);
  const { vertex } = raycast(ball, mesh.index, [6, 0, 0], [-1, 0, 0]);
  const pulled = drag(ball, vertex, [0.05, 0, 0], 12);
  assert.deepEqual(ball, before);
  assert.ok(extents(pulled).max[0] > extents(ball).max[0] + 0.3);
  near(extents(pulled).min[0], extents(ball).min[0], 0.12);
});

test('pulling keeps the amount of clay the same', () => {
  const { vertex } = raycast(ball, mesh.index, [6, 0, 0], [-1, 0, 0]);
  const pulled = drag(ball, vertex, [0.05, 0.01, 0], 25);
  near(volume(pulled, mesh.index) / volume(ball, mesh.index), 1, 0.01);
});

test('clay cannot be pushed through its far side', () => {
  const { vertex } = raycast(ball, mesh.index, [6, 0, 0], [-1, 0, 0]);
  const pushed = drag(ball, vertex, [-0.08, 0, 0], 80);
  const through = raycast(pushed, mesh.index, [6, at(pushed, vertex)[1], at(pushed, vertex)[2]], [-1, 0, 0]);
  const back = raycast(pushed, mesh.index, [-6, through.point[1], through.point[2]], [1, 0, 0]);
  assert.ok(through.point[0] - back.point[0] > 0.05);
  assert.ok(volume(pushed, mesh.index) > 0);
});

test('clay stops stretching at its limit', () => {
  const { vertex } = raycast(ball, mesh.index, [6, 0, 0], [-1, 0, 0]);
  const stretched = drag(ball, vertex, [0.1, 0, 0], 200);
  assert.ok(Math.hypot(...at(stretched, vertex)) < 3.6);
  assert.ok(stretched.every(Number.isFinite));
});

test('a pinch holds one connected patch', () => {
  const { ids, weights, vertex } = takeHold(mesh, ball, 0, 0.5);
  assert.equal(ids[0], vertex);
  assert.equal(weights[0], 1);
  assert.ok(ids.length > 20 && ids.length < mesh.count / 2);
  assert.ok(weights.every((w) => w > 0 && w <= 1));
});

test('clay that lost some of its volume grows back about its own centre', () => {
  const amount = volume(ball, mesh.index);
  const shifted = ball.map((n, i) => n * 0.98 + (i % 3 === 0 ? 1 : 0));
  const whole = keepVolume(mesh, shifted, amount);
  near(volume(whole, mesh.index) / amount, 1, 0.001);
  near(centroid(whole)[0], centroid(shifted)[0], 0.001);
  assert.equal(keepVolume(mesh, ball, NaN), ball);
});

test('a dab measures true distance even on stretched clay', () => {
  const stretched = Float32Array.from(mesh.rest, (n, i) => (i % 3 === 0 ? n * 2.5 : n));
  const dab = makeDab(mesh, stretched, front(stretched), { color: 2, intensity: 60 });
  assert.ok(validDab(dab));
  const size = (x, y) => {
    const offset = [x, y, Math.sqrt(1 - x * x - y * y)].map((n, i) => n - dab[i]);
    return Math.hypot(dot(dab.slice(3, 6), offset), dot(dab.slice(6, 9), offset));
  };
  near(size(BRUSH_RADIUS / 2.5, 0), 1, 0.08);
  near(size(0, BRUSH_RADIUS), 1, 0.08);
  near(dabReach(dab), BRUSH_RADIUS, 0.02);
});

test('dabs are checked before they are trusted', () => {
  assert.equal(validDab([1, 2]), false);
  assert.equal(validDab([0, 0, 1, 1, 0, 0, 0, 1, 0, 99, 50]), false);
  assert.equal(validDab([0, 0, 1, 1, 0, 0, 0, 1, 0, 3, NaN]), false);
  assert.ok(dabOpacity(100) > dabOpacity(10));
});

test('soft clay fires brighter than stiff clay', () => {
  const saturation = (color) => Number(color.match(/, ([\d.]+)%/)[1]);
  const steady = () => 0.5;
  assert.equal(firedPalette(1, steady).length, glazeColors.length);
  assert.ok(saturation(firedPalette(1, steady)[0]) > saturation(firedPalette(0.15, steady)[0]) * 5);
});

test('the kiln never makes a colour the renderer cannot read', () => {
  for (const softness of [0.15, 0.6, 1])
    for (const luck of [0, 0.5, 0.999])
      for (const color of firedPalette(softness, () => luck)) assert.match(color, /^hsl\(\d[\d.]*, \d[\d.]*%, \d[\d.]*%\)$/);
});
