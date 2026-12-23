import assert from 'node:assert/strict';
import { test } from 'node:test';
import { at, centroid, computeNormals, extents, raycast, volume } from '../clay/geometry.js';
import { knead, overlap, press } from '../clay/knead.js';
import { createClayMesh, freshClay } from '../clay/mesh.js';

const mesh = createClayMesh();
const ball = freshClay(mesh);
const normalsOf = (positions) => computeNormals(positions, mesh.index, new Float32Array(positions.length));
const front = (positions, x, y) => raycast(positions, mesh.index, [x, y, 6], [0, 0, -1]).vertex;
const width = (positions, axis = 0) => {
  const { min, max } = extents(positions);
  return max[axis] - min[axis];
};
const sameAmount = (positions) => Math.abs(volume(positions, mesh.index) / volume(ball, mesh.index) - 1) < 0.015;
const spread = [[-0.35, 0.3], [-0.12, 0.45], [0.12, 0.45], [0.35, 0.3], [-0.4, -0.15]];
const grasp = (positions) => [
  ...spread.map(([x, y]) => ({ vertex: front(positions, x, y), radius: 0.26 })),
  { vertex: front(positions, 0, 0), radius: 0.5 },
];

test('a closing hand gathers the clay from several sides into a ridge', () => {
  const patches = grasp(ball);
  const gap = (positions) => Math.hypot(...[0, 1, 2].map((axis) => at(positions, patches[0].vertex)[axis] - at(positions, patches[3].vertex)[axis]));
  let shape = ball;
  for (let i = 0; i < 20; i++)
    shape = knead(mesh, shape, normalsOf, patches.map((patch, f) => ({ ...patch, move: f < 5 ? [-spread[f][0] * 0.03, -spread[f][1] * 0.03, 0] : [0, 0, 0] })));
  assert.ok(gap(shape) < gap(ball) * 0.75, `fingers came from ${gap(ball)} to ${gap(shape)}`);
  assert.ok(extents(shape).max[2] > extents(ball).max[2] + 0.03);
  assert.ok(sameAmount(shape));
});

test('a turning hand twists the clay under it', () => {
  const patches = grasp(ball);
  let shape = ball;
  for (let i = 0; i < 20; i++)
    shape = knead(mesh, shape, normalsOf, patches.map((patch) => {
      const [x, y] = at(shape, patch.vertex);
      return { ...patch, move: [-y * 0.03, x * 0.03, 0] };
    }));
  const angle = (positions) => Math.atan2(at(positions, patches[1].vertex)[1], at(positions, patches[1].vertex)[0]);
  assert.ok(angle(shape) - angle(ball) > 0.3);
  assert.ok(sameAmount(shape));
});

test('two hands pulling apart make the clay longer and its waist thinner', () => {
  const side = (x) => raycast(ball, mesh.index, [x * 6, 0, 0], [-x, 0, 0]).vertex;
  const patches = [-1, 1].map((x) => ({ vertex: side(x), radius: 0.5 }));
  let shape = ball;
  for (let i = 0; i < 30; i++) shape = knead(mesh, shape, normalsOf, patches.map((patch, k) => ({ ...patch, move: [k ? 0.03 : -0.03, 0, 0] })));
  assert.ok(width(shape) > width(ball) + 1);
  assert.ok(width(shape, 1) < width(ball, 1));
  assert.ok(sameAmount(shape));
});

const paddle = (x, share = 0.5) => ({ centre: [x, 0, 0], normal: [-Math.sign(x), 0, 0], along: [0, 1, 0], length: 0.75, radius: 0.6, share });

test('a flat hand flattens one side, and the clay swells around it', () => {
  let shape = ball;
  for (let i = 0; i < 40; i++) shape = press(mesh, shape, normalsOf(shape), paddle(1.1 - i * 0.012)).positions;
  assert.ok(extents(shape).max[0] < extents(ball).max[0] - 0.2);
  assert.ok(width(shape, 1) > width(ball, 1) || width(shape, 2) > width(ball, 2));
  assert.ok(sameAmount(shape));
});

test('two flat hands leave a slab however hard they push', () => {
  let shape = ball;
  for (let i = 0; i < 160; i++)
    for (const side of [-1, 1]) shape = press(mesh, shape, normalsOf(shape), paddle(side * Math.max(0.01, 1.1 - i * 0.02))).positions;
  const middle = raycast(shape, mesh.index, [6, 0, 0], [-1, 0, 0]).point[0] - raycast(shape, mesh.index, [-6, 0, 0], [1, 0, 0]).point[0];
  assert.ok(middle > 0.35 && middle < 1.1, `middle is ${middle} thick`);
  assert.ok(shape.every(Number.isFinite));
  assert.ok(sameAmount(shape));
});

test('a hand beside the clay leaves it alone and knows how far away it is', () => {
  const away = paddle(1.6);
  assert.ok(overlap(ball, away) < -0.4);
  assert.equal(press(mesh, ball, normalsOf(ball), away).positions, ball);
});

test('long kneading never tears the clay or lets it wander off', () => {
  let shape = ball;
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;
  for (let round = 0; round < 25; round++) {
    const patches = grasp(shape);
    const pull = [random() * 0.08, random() * 0.08, random() * 0.05];
    for (let i = 0; i < 12; i++) shape = knead(mesh, shape, normalsOf, patches.map((patch) => ({ ...patch, move: pull.map((n) => n + random() * 0.04) })));
  }
  assert.ok(shape.every(Number.isFinite));
  assert.ok(Math.max(...[0, 1, 2].map((axis) => width(shape, axis))) < 5.6);
  assert.ok(Math.hypot(...centroid(shape)) < 2);
  assert.ok(sameAmount(shape));
});

test('fingers on both sides of a thin wall cannot meet through it', () => {
  let shape = ball;
  for (let i = 0; i < 160; i++)
    for (const side of [-1, 1]) shape = press(mesh, shape, normalsOf(shape), paddle(side * Math.max(0.01, 1.1 - i * 0.02))).positions;
  const side = (positions, x) => raycast(positions, mesh.index, [x * 6, 0, 0], [-x, 0, 0]);
  const patches = [-1, 1].map((x) => ({ vertex: side(shape, x).vertex, radius: 0.26 }));
  for (let i = 0; i < 60; i++) shape = knead(mesh, shape, normalsOf, patches.map((patch, k) => ({ ...patch, move: [k ? -0.03 : 0.03, 0, 0] })));
  const wall = side(shape, 1).point[0] - side(shape, -1).point[0];
  assert.ok(wall > 0.12, `wall is ${wall}`);
});
