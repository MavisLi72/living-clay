import assert from 'node:assert/strict';
import { test } from 'node:test';
import { at, volume } from '../clay/geometry.js';
import { createClayMesh, freshClay } from '../clay/mesh.js';
import { rub, settle, soothe } from '../clay/smooth.js';

const mesh = createClayMesh();
const ball = freshClay(mesh);
const amount = volume(ball, mesh.index);
const reach = (positions, v) => Math.hypot(...at(positions, v));

test('smooth clay is left exactly as it is', () => {
  assert.equal(soothe(mesh, ball), ball);
  assert.equal(settle(mesh, ball, amount), ball);
});

test('a needle slumps, a broad bump stays, and no clay is lost', () => {
  const needle = 500;
  const [nx, ny, nz] = at(ball, 9000).map((n) => n / reach(ball, 9000));
  const bumpy = ball.map((n, i) => {
    const v = Math.floor(i / 3);
    if (v === needle) return n * 1.3;
    const [x, y, z] = at(ball, v);
    const near = (x * nx + y * ny + z * nz) / reach(ball, v);
    return n * (1 + 0.25 * Math.max(0, (near - 0.85) / 0.15) ** 2);
  });
  let shape = bumpy;
  for (let i = 0; i < 18; i++) shape = settle(mesh, shape, volume(bumpy, mesh.index));
  assert.ok(reach(shape, needle) < reach(ball, needle) * 1.05);
  assert.ok(reach(shape, 9000) > reach(bumpy, 9000) * 0.97);
  assert.ok(Math.abs(volume(shape, mesh.index) / volume(bumpy, mesh.index) - 1) < 0.002);
  assert.ok(shape.every(Number.isFinite));
});

test('rubbing wears down marks under the hand and nowhere else', () => {
  const ridged = ball.map((n, i) => n * (1 + 0.05 * Math.sin(ball[Math.floor(i / 3) * 3] * 30)));
  const front = ridged.reduce((best, n, i) => (i % 3 === 2 && n > ridged[best * 3 + 2] ? (i - 2) / 3 : best), 0);
  const rough = (positions, near) => {
    let sum = 0;
    for (let v = 0; v < mesh.count; v++) {
      const away = Math.hypot(...at(ridged, v).map((n, axis) => n - at(ridged, front)[axis]));
      if (near ? away < 0.25 : away > 0.7) sum += Math.abs(reach(positions, v) / reach(ball, v) - 1);
    }
    return sum;
  };
  let shape = ridged;
  for (let i = 0; i < 8; i++) shape = rub(mesh, shape, [{ point: at(shape, front), radius: 0.62 }]);
  assert.ok(rough(shape, true) < rough(ridged, true) * 0.6, `${rough(ridged, true)} to ${rough(shape, true)}`);
  assert.ok(Math.abs(rough(shape, false) / rough(ridged, false) - 1) < 0.05);
  assert.ok(Math.abs(volume(shape, mesh.index) / volume(ridged, mesh.index) - 1) < 0.002);
});
