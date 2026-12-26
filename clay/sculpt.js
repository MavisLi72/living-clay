// Moves clay. Every function returns a new Float32Array and leaves its input
// alone, so an undo step is simply a reference to the previous shape.
import { add, at, centroid, clamp, dot, raycast, scale, smoothstep, sub, volume } from './geometry.js';

export const PINCH_RADIUS = 0.72;
const THINNEST = 0.16;
export const PINCH_REACH = 2.9;
const ALONG = 0.42;
const ACROSS = 0.12;

// The patch a pinch takes hold of. Walking the surface outward from the grabbed
// vertex keeps a nearby horn, or the far wall, out of the pinch.
export function takeHold(mesh, positions, vertex, radius = PINCH_RADIUS) {
  const center = at(positions, vertex);
  const seen = new Set([vertex]);
  const ids = [];
  const weights = [];
  for (const v of seen) {
    const distance = Math.hypot(...sub(at(positions, v), center));
    if (distance >= radius) continue;
    ids.push(v);
    weights.push((1 - (distance / radius) ** 2) ** 2);
    for (let i = mesh.starts[v]; i < mesh.starts[v + 1]; i++) seen.add(mesh.links[i]);
  }
  return { vertex, ids: Uint32Array.from(ids), weights: Float32Array.from(weights) };
}

export function pull(mesh, positions, normals, hold, movement) {
  const step = resist(mesh, positions, normals, hold.vertex, movement);
  const moved = new Float32Array(positions);
  hold.ids.forEach((v, i) => {
    const weight = hold.weights[i];
    moved[v * 3] += step[0] * weight;
    moved[v * 3 + 1] += step[1] * weight;
    moved[v * 3 + 2] += step[2] * weight;
  });
  return keepVolume(mesh, relax(mesh, moved, normals, hold), volume(positions, mesh.index));
}

// Clay cannot be pushed through itself or stretched forever.
function resist(mesh, positions, normals, vertex, movement) {
  const length = Math.hypot(...movement);
  if (length < 1e-6) return [0, 0, 0];
  const direction = scale(movement, 1 / length);
  const point = at(positions, vertex);
  let give = 1;
  if (dot(direction, at(normals, vertex)) < 0) {
    const wall = raycast(positions, mesh.index, add(point, scale(direction, 0.02)), direction);
    if (wall) give = smoothstep(THINNEST, THINNEST * 2.6, wall.distance + 0.02);
  }
  const reach = sub(point, centroid(positions));
  if (dot(reach, direction) > 0)
    give *= 1 - smoothstep(PINCH_REACH * 0.72, PINCH_REACH, Math.hypot(...reach));
  return scale(movement, give);
}

// Slide neighbours back into an even spread so long pulls stay smooth. Mostly
// along the surface; a touch across it rounds the tip like a thumb would.
// Written with plain numbers because it visits thousands of vertices per frame.
export function relax(mesh, positions, normals, hold) {
  const { starts, links } = mesh;
  const relaxed = new Float32Array(positions);
  for (let i = 0; i < hold.ids.length; i++) {
    const v = hold.ids[i];
    const share = 1 / (starts[v + 1] - starts[v]);
    let x = -positions[v * 3];
    let y = -positions[v * 3 + 1];
    let z = -positions[v * 3 + 2];
    for (let n = starts[v]; n < starts[v + 1]; n++) {
      x += positions[links[n] * 3] * share;
      y += positions[links[n] * 3 + 1] * share;
      z += positions[links[n] * 3 + 2] * share;
    }
    const nx = normals[v * 3];
    const ny = normals[v * 3 + 1];
    const nz = normals[v * 3 + 2];
    const soft = Math.min(1, hold.weights[i] * 3);
    const across = (x * nx + y * ny + z * nz) * (ACROSS - ALONG) * soft;
    relaxed[v * 3] += x * ALONG * soft + nx * across;
    relaxed[v * 3 + 1] += y * ALONG * soft + ny * across;
    relaxed[v * 3 + 2] += z * ALONG * soft + nz * across;
  }
  return relaxed;
}

// Grow or shrink about the centre until there is as much clay as before.
export function keepVolume(mesh, positions, target) {
  const middle = centroid(positions);
  return resize(mesh, positions, target, middle, middle);
}

// However clay is worked there is as much of it as before, and it stays on its
// wheel: hands reshape it but do not carry it off.
export function keepWhole(mesh, before, after) {
  return resize(mesh, after, volume(before, mesh.index), centroid(after), centroid(before));
}

function resize(mesh, positions, target, [x, y, z], to) {
  const current = volume(positions, mesh.index);
  if (!(current > 0) || !(target > 0)) return positions;
  const factor = clamp(Math.cbrt(target / current), 0.96, 1.04);
  const resized = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    resized[i] = to[0] + (positions[i] - x) * factor;
    resized[i + 1] = to[1] + (positions[i + 1] - y) * factor;
    resized[i + 2] = to[2] + (positions[i + 2] - z) * factor;
  }
  return resized;
}
