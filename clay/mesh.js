// The lump of clay as data: an even icosphere plus who-touches-whom.
// `rest` holds the unit direction each vertex started from. It never changes,
// so textures and glaze stay stuck to the clay while its positions move.
export const CLAY_DETAIL = 36;

const GOLDEN = (1 + Math.sqrt(5)) / 2;
const CORNERS = [
  [-1, GOLDEN, 0], [1, GOLDEN, 0], [-1, -GOLDEN, 0], [1, -GOLDEN, 0],
  [0, -1, GOLDEN], [0, 1, GOLDEN], [0, -1, -GOLDEN], [0, 1, -GOLDEN],
  [GOLDEN, 0, -1], [GOLDEN, 0, 1], [-GOLDEN, 0, -1], [-GOLDEN, 0, 1],
];
const FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
  [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
  [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
];

export function createClayMesh(detail = CLAY_DETAIL) {
  const rest = [];
  const index = [];
  const known = new Map();

  function vertex(x, y, z) {
    const length = Math.hypot(x, y, z);
    const unit = [x / length, y / length, z / length];
    const key = unit.map((n) => Math.round(n * 1e5)).join();
    if (!known.has(key)) {
      known.set(key, rest.length / 3);
      rest.push(...unit);
    }
    return known.get(key);
  }

  for (const [a, b, c] of FACES) {
    const [A, B, C] = [CORNERS[a], CORNERS[b], CORNERS[c]];
    const rows = [];
    for (let i = 0; i <= detail; i++) {
      const row = [];
      for (let j = 0; j <= detail - i; j++) {
        const k = detail - i - j;
        row.push(vertex(
          A[0] * k + B[0] * i + C[0] * j,
          A[1] * k + B[1] * i + C[1] * j,
          A[2] * k + B[2] * i + C[2] * j,
        ));
      }
      rows.push(row);
    }
    for (let i = 0; i < detail; i++) {
      for (let j = 0; j < detail - i; j++) {
        index.push(rows[i][j], rows[i + 1][j], rows[i][j + 1]);
        if (j < detail - i - 1)
          index.push(rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]);
      }
    }
  }

  const count = rest.length / 3;
  return {
    count,
    rest: new Float32Array(rest),
    index: new Uint32Array(index),
    ...linkNeighbors(index, count),
  };
}

// Neighbours of vertex v live in links[starts[v] … starts[v + 1]).
function linkNeighbors(index, count) {
  const sets = Array.from({ length: count }, () => new Set());
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
    sets[a].add(b).add(c);
    sets[b].add(a).add(c);
    sets[c].add(a).add(b);
  }
  const starts = new Uint32Array(count + 1);
  sets.forEach((set, i) => (starts[i + 1] = starts[i] + set.size));
  return { starts, links: Uint32Array.from(sets.flatMap((set) => [...set])) };
}

// A hand-patted ball: slightly squat, with a few soft lumps.
export function freshClay(mesh) {
  const positions = new Float32Array(mesh.rest.length);
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = mesh.rest.subarray(i, i + 3);
    const lump =
      1 +
      0.035 * Math.sin(3.1 * x + 1.7 * y + 0.4) +
      0.03 * Math.sin(2.7 * y - 2.2 * z + 1.9) +
      0.022 * Math.sin(4.3 * z + 2.9 * x + 2.6);
    positions[i] = x * lump * 1.03;
    positions[i + 1] = y * lump * 0.94;
    positions[i + 2] = z * lump;
  }
  return positions;
}
