// Read-only questions about a clay shape. Vectors are plain [x, y, z] arrays.
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const normalize = (a) => scale(a, 1 / (Math.hypot(...a) || 1));
export const at = (array, i) => [array[i * 3], array[i * 3 + 1], array[i * 3 + 2]];
export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (low, high, value) => {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};

// Nearest triangle along a ray, or null. Möller–Trumbore over flat arrays:
// about half a millisecond for the whole lump, so no acceleration structure.
export function raycast(positions, index, origin, direction, minimum = 1e-4) {
  const [ox, oy, oz] = origin;
  const [dx, dy, dz] = direction;
  let distance = Infinity;
  let face = -1;
  let hitU = 0;
  let hitV = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3;
    const b = index[i + 1] * 3;
    const c = index[i + 2] * 3;
    const ax = positions[a];
    const ay = positions[a + 1];
    const az = positions[a + 2];
    const e1x = positions[b] - ax;
    const e1y = positions[b + 1] - ay;
    const e1z = positions[b + 2] - az;
    const e2x = positions[c] - ax;
    const e2y = positions[c + 1] - ay;
    const e2z = positions[c + 2] - az;
    const px = dy * e2z - dz * e2y;
    const py = dz * e2x - dx * e2z;
    const pz = dx * e2y - dy * e2x;
    const determinant = e1x * px + e1y * py + e1z * pz;
    if (determinant > -1e-12 && determinant < 1e-12) continue;
    const inverse = 1 / determinant;
    const tx = ox - ax;
    const ty = oy - ay;
    const tz = oz - az;
    const u = (tx * px + ty * py + tz * pz) * inverse;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const v = (dx * qx + dy * qy + dz * qz) * inverse;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) * inverse;
    if (t > minimum && t < distance) {
      distance = t;
      face = i;
      hitU = u;
      hitV = v;
    }
  }
  if (face < 0) return null;
  const weights = [1 - hitU - hitV, hitU, hitV];
  const corners = [index[face], index[face + 1], index[face + 2]];
  return {
    distance,
    corners,
    weights,
    vertex: corners[weights.indexOf(Math.max(...weights))],
    point: add(origin, scale(direction, distance)),
  };
}

// Blend a per-vertex attribute at a raycast hit.
export function sampleAt(attribute, { corners, weights }) {
  return corners.reduce(
    (sum, corner, i) => add(sum, scale(at(attribute, corner), weights[i])),
    [0, 0, 0],
  );
}

// Writes into `out`: this runs every frame while clay is moving.
export function computeNormals(positions, index, out) {
  out.fill(0);
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3;
    const b = index[i + 1] * 3;
    const c = index[i + 2] * 3;
    const ux = positions[b] - positions[a];
    const uy = positions[b + 1] - positions[a + 1];
    const uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a];
    const vy = positions[c + 1] - positions[a + 1];
    const vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) {
      out[v] += nx;
      out[v + 1] += ny;
      out[v + 2] += nz;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const length = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    out[i] /= length;
    out[i + 1] /= length;
    out[i + 2] /= length;
  }
  return out;
}

export function volume(positions, index) {
  let total = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3;
    const b = index[i + 1] * 3;
    const c = index[i + 2] * 3;
    total +=
      positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) +
      positions[a + 1] * (positions[b + 2] * positions[c] - positions[b] * positions[c + 2]) +
      positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c]);
  }
  return total / 6;
}

export function centroid(positions) {
  let [x, y, z] = [0, 0, 0];
  for (let i = 0; i < positions.length; i += 3) {
    x += positions[i];
    y += positions[i + 1];
    z += positions[i + 2];
  }
  return scale([x, y, z], 3 / positions.length);
}

// Box around the shape as seen along three unit axes (rows of a rotation).
export function extents(positions, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const value =
        positions[i] * axes[axis][0] +
        positions[i + 1] * axes[axis][1] +
        positions[i + 2] * axes[axis][2];
      if (value < min[axis]) min[axis] = value;
      if (value > max[axis]) max[axis] = value;
    }
  }
  return { min, max };
}
