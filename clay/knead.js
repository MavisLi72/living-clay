// Kneading: many places in the clay moved at once by fingers and palms, or
// pushed in by a flat hand. Every function returns new positions and leaves its
// input alone.
import { displacement } from './elastic.js';
import { at, centroid, clamp, dot, scale, smoothstep, sub, volume } from './geometry.js';
import { keepVolume, relax } from './sculpt.js';
import { settle, soothe } from './smooth.js';
import { flatten, stretch } from './stretch.js';

const THINNEST = 0.2;
const LONGEST = 2.2;
const LONGEST_STEP = 0.07;
const MOST_STEPS = 3;
const MOST_SWELL = 0.03;
const KEEP_CENTRE = 0.3;
const SLAB = 0.5;
const BROAD = 0.8;
const WORKED = 0.12;
const FLESH = 0.35;
const CROWDED = 0.16;
const ROOMY = 0.42;

// `contacts`: [{ hand, vertex, radius, move }], each move in the clay's own space.
export function knead(mesh, positions, normalsOf, touching, reach = LONGEST) {
  const { positions: drawn, contacts } = stretch(positions, touching, reach);
  const longest = Math.max(...contacts.map(({ move }) => Math.hypot(...move)));
  if (!(longest > 1e-6)) return drawn;
  const steps = Math.min(MOST_STEPS, Math.ceil(longest / LONGEST_STEP));
  const share = Math.min(1 / steps, LONGEST_STEP / longest);
  let shape = drawn;
  for (let i = 0; i < steps; i++) shape = step(mesh, shape, normalsOf(shape), contacts, share, reach);
  return keepVolume(mesh, shape, volume(positions, mesh.index));
}

function step(mesh, positions, normals, contacts, share, reach) {
  const holds = resist(positions, normals, keepApart(positions, contacts.map((contact) => ({ ...contact, move: scale(contact.move, share) }))), reach);
  const field = displacement(positions, holds);
  const centre = centroid(positions);
  let most = 0;
  for (let i = 0; i < field.length; i += 3) most = Math.max(most, field[i] ** 2 + field[i + 1] ** 2 + field[i + 2] ** 2);
  if (!(most > 1e-14)) return positions;
  const ids = new Uint32Array(mesh.count);
  const weights = new Float32Array(mesh.count);
  const moved = new Float32Array(positions.length);
  const worked = 1 / Math.sqrt(most);
  let count = 0;
  for (let v = 0, i = 0; v < mesh.count; v++, i += 3) {
    const [px, py, pz] = [positions[i] - centre[0], positions[i + 1] - centre[1], positions[i + 2] - centre[2]];
    let [x, y, z] = [field[i], field[i + 1], field[i + 2]];
    // Every part of it, held or not, stays within reach of the wheel.
    const far = Math.sqrt(px * px + py * py + pz * pz);
    const out = (x * px + y * py + z * pz) / (far || 1);
    if (out > 0 && far > reach * 0.72) {
      const held = (out * smoothstep(reach * 0.72, reach, far)) / far;
      x -= px * held;
      y -= py * held;
      z -= pz * held;
    }
    moved[i] = positions[i] + x;
    moved[i + 1] = positions[i + 1] + y;
    moved[i + 2] = positions[i + 2] + z;
    const part = Math.sqrt(x * x + y * y + z * z) * worked;
    if (part < WORKED) continue;
    ids[count] = v;
    weights[count++] = (part - WORKED) * 0.33;
  }
  return soothe(mesh, relax(mesh, moved, normals, { ids: ids.subarray(0, count), weights: weights.subarray(0, count) }));
}

// Clay caught between closing fingers takes up room, so fingertips come only so
// near each other. What they do together is left alone.
function keepApart(positions, contacts) {
  const points = contacts.map(({ vertex }) => at(positions, vertex));
  return contacts.map((contact, i) => {
    const move = points.reduce((sum, other, j) => {
      if (i === j) return sum;
      const gap = sub(other, points[i]);
      const distance = Math.hypot(...gap) || 1e-6;
      const toward = scale(gap, 1 / distance);
      const nearing = dot(sub(contact.move, contacts[j].move), toward);
      if (nearing <= 0 || distance > ROOMY) return sum;
      return sub(sum, scale(toward, (nearing / 2) * (1 - smoothstep(CROWDED, ROOMY, distance))));
    }, contact.move);
    // Several neighbours at once must not add up to a push backwards.
    return { ...contact, move: Math.hypot(...move) > Math.hypot(...contact.move) ? contact.move : move };
  });
}

// Two fingers cannot meet through the clay, and it cannot stretch forever.
function resist(positions, normals, contacts, maxReach) {
  const centre = centroid(positions);
  const points = contacts.map(({ vertex }) => at(positions, vertex));
  const faces = contacts.map(({ vertex }) => at(normals, vertex));
  return contacts.map(({ radius, move }, i) => {
    const point = points[i];
    const length = Math.hypot(...move);
    if (length < 1e-9) return { point, radius, move };
    const direction = scale(move, 1 / length);
    let give = 1;
    points.forEach((other, j) => {
      if (i === j || dot(faces[i], faces[j]) > 0) return;
      const gap = sub(other, point);
      const distance = Math.hypot(...gap);
      if (dot(gap, direction) > 0.5 * distance) give = Math.min(give, smoothstep(THINNEST, THINNEST * 2.2, distance));
    });
    const reach = sub(point, centre);
    const far = Math.hypot(...reach);
    if (dot(reach, direction) > 0) give *= 1 - smoothstep(maxReach * 0.72, maxReach, far);
    // Digging toward the middle gets harder the deeper it goes.
    else if (dot(reach, direction) < -0.5 * far) give *= smoothstep(KEEP_CENTRE * 0.8, KEEP_CENTRE * 2, far);
    // Pulling takes a handful; pushing in is done with the whole breadth of it.
    const inward = Math.max(0, -dot(faces[i], direction));
    return { point, radius: radius * (1 + BROAD * inward), move: scale(move, give) };
  });
}

// A flat hand: clay on its side of the plane is carried along to the plane.
// `paddle`: { centre, normal (into the clay), along, length, radius, share }.
export function press(mesh, before, normals, paddle) {
  const plane = limit(before, paddle);
  const { positions, give } = flatten(before, plane.normal, Math.max(0, overlap(before, plane)) * paddle.share, LONGEST);
  const share = paddle.share * give;
  const weight = new Float32Array(mesh.count);
  const swell = new Float32Array(mesh.count);
  const moved = new Float32Array(positions);
  let deepest = 0;
  for (let v = 0; v < mesh.count; v++) {
    const { depth: straight, beside } = under(positions, v, plane);
    // The edges of a hand are round and soft, so they leave no step.
    const depth = straight - FLESH * Math.max(0, beside - 0.75) ** 2;
    const cover = 1 - smoothstep(0.55, 1.35, beside);
    if (depth > 0 && cover > 0) {
      const push = Math.min(LONGEST_STEP, depth * cover * share);
      for (let axis = 0; axis < 3; axis++) moved[v * 3 + axis] += plane.normal[axis] * push;
      weight[v] = Math.min(1, cover * Math.min(1, depth * 12));
      deepest = Math.max(deepest, push);
    }
    const band = smoothstep(0.7, 1.25, beside) * (1 - smoothstep(1.5, 2.6, beside));
    // Beside the hand, but never higher than the hand itself.
    if (straight < 0 && straight > -0.95 && band > 0) swell[v] = band * smoothstep(0.02, 0.3, -straight) * (1 - smoothstep(0.55, 0.95, -straight));
  }
  if (deepest < 1e-4) return { positions: before, deepest: 0 };
  return { positions: finish(mesh, positions, moved, normals, weight, swell), deepest };
}

// How far the clay reaches past a flat hand held here. Negative: a gap.
export function overlap(positions, paddle) {
  let most = -Infinity;
  for (let v = 0; v < positions.length / 3; v++) {
    const { depth, beside } = under(positions, v, paddle);
    if (beside < 0.8 && depth > most) most = depth;
  }
  return most;
}

function under(positions, v, { centre, normal, along, length, radius }) {
  const x = positions[v * 3] - centre[0];
  const y = positions[v * 3 + 1] - centre[1];
  const z = positions[v * 3 + 2] - centre[2];
  const into = x * normal[0] + y * normal[1] + z * normal[2];
  const run = clamp(x * along[0] + y * along[1] + z * along[2], -length / 2, length / 2);
  const [sx, sy, sz] = [x - into * normal[0] - run * along[0], y - into * normal[1] - run * along[1], z - into * normal[2] - run * along[2]];
  return { depth: -into, beside: Math.sqrt(sx * sx + sy * sy + sz * sz) / radius };
}

// A hand stops short of the middle, so two hands leave a slab, not a sheet.
function limit(positions, paddle) {
  const room = dot(sub(centroid(positions), paddle.centre), paddle.normal);
  if (room >= SLAB) return paddle;
  return { ...paddle, centre: sub(paddle.centre, scale(paddle.normal, SLAB - room)) };
}

function finish(mesh, before, moved, normals, weight, swell) {
  const ids = [];
  const weights = [];
  for (let v = 0; v < mesh.count; v++) {
    const w = Math.max(weight[v], swell[v] * 0.6);
    if (w <= 0.001) continue;
    ids.push(v);
    weights.push(w * 0.5);
  }
  const amount = volume(before, mesh.index);
  const swollen = swellUp(mesh, moved, normals, swell, amount);
  const smooth = relax(mesh, relax(mesh, swollen, normals, { ids, weights }), normals, { ids, weights });
  return settle(mesh, smooth, amount);
}

// Give displaced clay back around the hand, along the surface's own direction.
function swellUp(mesh, positions, normals, swell, amount) {
  const missing = amount - volume(positions, mesh.index);
  const grow = (height) => {
    const grown = new Float32Array(positions);
    for (let v = 0; v < mesh.count; v++)
      if (swell[v]) for (let axis = 0; axis < 3; axis++) grown[v * 3 + axis] += normals[v * 3 + axis] * swell[v] * height;
    return grown;
  };
  const trial = 0.01;
  const gained = volume(grow(trial), mesh.index) - volume(positions, mesh.index);
  if (!(gained > 1e-6)) return positions;
  return grow(clamp((missing / gained) * trial, -MOST_SWELL, MOST_SWELL));
}
