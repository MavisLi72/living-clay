// Clay has no needles or knife edges: anything finer than a small bead slumps.
// These round only what is too sharp, so finger marks and forms stay.
import { smoothstep, volume } from './geometry.js';
import { keepVolume } from './sculpt.js';

// How far a point stands out from its neighbours, in edge lengths. About 0.17
// is a bead a tenth of the clay's radius; a flat or gently curved place is ~0.
const ROUND = 0.16;
const NEEDLE = 0.5;
const YIELD = 0.6;

export function soothe(mesh, positions) {
  const { starts, links, count } = mesh;
  const soothed = new Float32Array(positions);
  let sharp = 0;
  for (let v = 0, i = 0; v < count; v++, i += 3) {
    const [px, py, pz] = [positions[i], positions[i + 1], positions[i + 2]];
    const share = 1 / (starts[v + 1] - starts[v]);
    let [x, y, z, edge] = [0, 0, 0, 0];
    for (let n = starts[v]; n < starts[v + 1]; n++) {
      const j = links[n] * 3;
      const dx = positions[j] - px;
      const dy = positions[j + 1] - py;
      const dz = positions[j + 2] - pz;
      x += dx;
      y += dy;
      z += dz;
      edge += Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    const out = Math.sqrt(x * x + y * y + z * z) / (edge || 1);
    if (out < ROUND) continue;
    const give = smoothstep(ROUND, NEEDLE, out) * YIELD * share;
    soothed[i] += x * give;
    soothed[i + 1] += y * give;
    soothed[i + 2] += z * give;
    sharp++;
  }
  return sharp ? soothed : positions;
}

// Let worked clay come to rest: several rounds, without losing any of it.
export function settle(mesh, positions, amount, rounds = 2) {
  let shape = positions;
  for (let i = 0; i < rounds; i++) shape = soothe(mesh, shape);
  return shape === positions ? positions : keepVolume(mesh, shape, amount);
}

// Fingers sliding over the clay between two squeezes work the last marks in.
// `spots`: [{ point, radius }].
export function rub(mesh, positions, spots, rounds = 3) {
  const { starts, links, count } = mesh;
  const under = [];
  for (let v = 0, i = 0; v < count; v++, i += 3) {
    let most = 0;
    for (const { point, radius } of spots) {
      const away = Math.hypot(positions[i] - point[0], positions[i + 1] - point[1], positions[i + 2] - point[2]);
      most = Math.max(most, 1 - smoothstep(radius * 0.5, radius, away));
    }
    if (most > 0.01) under.push([v, most * YIELD]);
  }
  let shape = positions;
  for (let round = 0; round < rounds; round++) {
    const rubbed = new Float32Array(shape);
    for (const [v, weight] of under) {
      const share = weight / (starts[v + 1] - starts[v]);
      for (let axis = 0; axis < 3; axis++) {
        const own = shape[v * 3 + axis];
        let sum = 0;
        for (let n = starts[v]; n < starts[v + 1]; n++) sum += shape[links[n] * 3 + axis] - own;
        rubbed[v * 3 + axis] += sum * share;
      }
    }
    shape = rubbed;
  }
  return keepVolume(mesh, shape, volume(positions, mesh.index));
}
