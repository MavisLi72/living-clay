// How a soft, solid body moves when it is held in a few places. Each hold moves
// a ball of clay, inside and out, by the "regularized Kelvinlet" of de Goes and
// James (2017): smooth everywhere, and it keeps volume by itself, so clay that
// is squeezed together bulges and clay that is drawn out gets slimmer.
const FALLOFF = 2.2;
const CALM = 0.14;
const STRONGEST = 2.6;

// The two numbers that describe a hold's pull at squared distance `rr`.
function kernel(rr, near, scale) {
  const far = near * FALLOFF;
  const a = 1 / Math.sqrt(rr + near * near);
  const b = 1 / Math.sqrt(rr + far * far);
  const [a3, b3] = [a * a * a, b * b * b];
  return [
    (0.5 * (a - b) + 0.5 * (near * near * a3 - far * far * b3)) * scale,
    0.5 * (a3 - b3) * scale,
  ];
}
const strength = (near) => 1 / (1 / near - 1 / (near * FALLOFF));

// `holds`: [{ point, radius, move }]. Finds how hard each has to pull so that
// all of them together take every held point where it should go.
export function forces(holds) {
  const size = holds.length * 3;
  const rows = Array.from({ length: size }, () => new Float64Array(size + 1));
  holds.forEach((to, i) => {
    holds.forEach((from, j) => {
      const r = to.point.map((n, axis) => n - from.point[axis]);
      const [even, along] = kernel(r[0] ** 2 + r[1] ** 2 + r[2] ** 2, from.radius, strength(from.radius));
      for (let m = 0; m < 3; m++) for (let n = 0; n < 3; n++)
        rows[i * 3 + m][j * 3 + n] = along * r[m] * r[n] + (m === n ? even + (i === j ? CALM : 0) : 0);
    });
    to.move.forEach((n, axis) => (rows[i * 3 + axis][size] = n));
  });
  const solved = solve(rows, size);
  const most = STRONGEST * Math.max(...holds.map(({ move }) => Math.hypot(...move)));
  return holds.map((hold, i) => {
    const pull = [solved[i * 3], solved[i * 3 + 1], solved[i * 3 + 2]];
    const eased = Math.min(1, most / (Math.hypot(...pull) || 1));
    return { ...hold, pull: pull.map((n) => n * eased) };
  });
}

// Gaussian elimination. Works in its own rows, which nobody else sees.
function solve(rows, size) {
  for (let column = 0; column < size; column++) {
    let best = column;
    for (let row = column + 1; row < size; row++) if (Math.abs(rows[row][column]) > Math.abs(rows[best][column])) best = row;
    [rows[column], rows[best]] = [rows[best], rows[column]];
    for (let row = 0; row < size; row++) {
      if (row === column) continue;
      const share = rows[row][column] / rows[column][column];
      for (let n = column; n <= size; n++) rows[row][n] -= share * rows[column][n];
    }
  }
  return rows.map((row, i) => row[size] / row[i]);
}

// How far every point moves. Plain numbers: this visits every vertex.
export function displacement(positions, holds) {
  const field = new Float32Array(positions.length);
  for (const { point, radius, pull } of forces(holds)) {
    const half = strength(radius) / 2;
    const [px, py, pz] = pull;
    const [cx, cy, cz] = point;
    const near = radius * radius;
    const far = near * FALLOFF * FALLOFF;
    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i] - cx;
      const y = positions[i + 1] - cy;
      const z = positions[i + 2] - cz;
      // The same as `kernel`, written out so nothing is allocated per point.
      const rr = x * x + y * y + z * z;
      const a = 1 / Math.sqrt(rr + near);
      const b = 1 / Math.sqrt(rr + far);
      const a3 = a * a * a;
      const b3 = b * b * b;
      const even = (a - b + near * a3 - far * b3) * half;
      const shared = (a3 - b3) * half * (x * px + y * py + z * pz);
      field[i] += even * px + shared * x;
      field[i + 1] += even * py + shared * y;
      field[i + 2] += even * pz + shared * z;
    }
  }
  return field;
}
