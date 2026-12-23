// Glaze is a list of round dabs. Each is stored against the clay's rest sphere
// together with how the surface was stretched where it landed, so a dab looks
// round on the finished piece even where the clay was pulled long and thin.
import { at, cross, dot, normalize, sampleAt, scale, sub } from './geometry.js';

export const BRUSH_RADIUS = 0.13;
export const DAB_SPACING = 0.32;
export const DAB_LENGTH = 11;
export const MAX_DABS = 12000;

export const glazeColors = [
  ['Coral', 8, 76, 60],
  ['Amber', 38, 88, 54],
  ['Lemon', 57, 79, 55],
  ['Moss', 89, 46, 44],
  ['Jade', 157, 58, 42],
  ['Lagoon', 199, 72, 50],
  ['Iris', 260, 65, 63],
  ['Berry', 322, 63, 56],
  ['White', 0, 0, 98],
  ['Black', 0, 0, 8],
  ['Brown', 23, 54, 34],
];

// Hues wrap into 0–360: the renderer reads a negative one as white.
export const glazeCSS = (hue, saturation, lightness) =>
  `hsl(${((hue % 360) + 360) % 360}, ${saturation}%, ${lightness}%)`;

// [center xyz, metric row a xyz, metric row b xyz, color, intensity]
export function makeDab(mesh, positions, hit, { radius = BRUSH_RADIUS, color, intensity }) {
  const center = normalize(sampleAt(mesh.rest, hit));
  const u1 = normalize(cross(center, Math.abs(center[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const u2 = cross(center, u1);
  const [[a, b], [c, d]] = localStretch(mesh, positions, hit.vertex, u1, u2);
  const rowA = u1.map((n, i) => (a * n + b * u2[i]) / radius);
  const rowB = u1.map((n, i) => (c * n + d * u2[i]) / radius);
  return [...center, ...rowA, ...rowB, color, intensity].map((n) => Math.round(n * 1e4) / 1e4);
}

// Least-squares 2×2 map from the rest sphere to the shaped surface, fitted over
// a vertex and its neighbours.
function localStretch(mesh, positions, vertex, u1, u2) {
  const origin = at(positions, vertex);
  const restOrigin = at(mesh.rest, vertex);
  const ring = Array.from(mesh.links.subarray(mesh.starts[vertex], mesh.starts[vertex + 1]));
  const offsets = ring.map((v) => sub(at(positions, v), origin));
  const normal = normalize(
    offsets.reduce((sum, offset, i) => {
      const turn = cross(offset, offsets[(i + 1) % offsets.length]);
      return dot(turn, sum) < 0 ? sub(sum, turn) : sub(sum, scale(turn, -1));
    }, [0, 0, 0]),
  );
  const e1 = normalize(cross(normal, Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const e2 = cross(normal, e1);
  let [xx, xy, yy, px, py, qx, qy] = [0, 0, 0, 0, 0, 0, 0];
  ring.forEach((v, i) => {
    const rest = sub(at(mesh.rest, v), restOrigin);
    const [x, y] = [dot(rest, u1), dot(rest, u2)];
    const [p, q] = [dot(offsets[i], e1), dot(offsets[i], e2)];
    xx += x * x; xy += x * y; yy += y * y;
    px += p * x; py += p * y; qx += q * x; qy += q * y;
  });
  const determinant = xx * yy - xy * xy;
  if (determinant < 1e-12) return [[1, 0], [0, 1]];
  return [
    [(px * yy - py * xy) / determinant, (py * xx - px * xy) / determinant],
    [(qx * yy - qy * xy) / determinant, (qy * xx - qx * xy) / determinant],
  ];
}

// How far a dab reaches on the rest sphere, for sizing the quad that draws it.
export function dabReach(dab) {
  const a = dab.slice(3, 6);
  const b = dab.slice(6, 9);
  const [aa, bb, ab] = [dot(a, a), dot(b, b), dot(a, b)];
  const middle = (aa + bb) / 2;
  const smallest = middle - Math.sqrt(Math.max(0, middle * middle - aa * bb + ab * ab));
  return Math.min(1.2, 1 / Math.sqrt(Math.max(smallest, 0.7)));
}

// Overlapping dabs build up; this is the share one dab needs so that a single
// pass of the brush arrives at the chosen intensity.
export function dabOpacity(intensity) {
  const target = 0.1 + 0.88 * (intensity / 100);
  return 1 - (1 - target) ** (DAB_SPACING * 0.75);
}

export function validDab(dab) {
  return (
    Array.isArray(dab) &&
    dab.length === DAB_LENGTH &&
    dab.every(Number.isFinite) &&
    Number.isInteger(dab[9]) &&
    dab[9] >= 0 &&
    dab[9] < glazeColors.length
  );
}

// A soft clay takes colour well; a stiff one fires dull and unpredictable.
export function firedPalette(softness, random = Math.random) {
  const progress = Math.min(1, Math.max(0, (softness - 0.15) / 0.85));
  const mix = (from, to) => from + (to - from) * progress;
  const vary = (from, to) => (random() * 2 - 1) * mix(from, to);
  const percent = (n) => Math.min(100, Math.max(0, n));
  return glazeColors.map(([, hue, saturation, lightness]) =>
    glazeCSS(
      hue + vary(27, 4),
      percent(saturation * mix(0.08, 0.98) + vary(4, 2)),
      percent(mix(47, lightness) + vary(8, 2)),
    ),
  );
}
