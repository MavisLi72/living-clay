// The whole lump gives a little wherever it is drawn or pushed: two hands
// pulling make all of it longer and slimmer, not just the clay under them. This
// part is perfectly even, so it can go on and on without tearing anything.
import { add, at, centroid, clamp, cross, dot, normalize, scale, smoothstep, sub } from './geometry.js';

const BETWEEN_HANDS = 0.85;
const FROM_THE_MIDDLE = 0.35;
const UNDER_A_PALM = 0.8;
const MOST = 0.12;
const NEAREST = 0.5;
const FLATTEST = [0.45, 0.85];

const mean = (list) => list.reduce((sum, n) => sum.map((m, i) => m + n[i] / list.length), [0, 0, 0]);

// What each hand holds, and where it wants to go.
function handsOf(positions, contacts) {
  const hands = new Map();
  for (const contact of contacts) hands.set(contact.hand, [...(hands.get(contact.hand) ?? []), contact]);
  return [...hands].map(([hand, held]) => ({ hand, point: mean(held.map(({ vertex }) => at(positions, vertex))), move: mean(held.map(({ move }) => move)) }));
}

// How far the clay reaches from its middle, the longer way.
function lengthAlong(positions, middle, axis) {
  let far = 0;
  for (let i = 0; i < positions.length; i += 3)
    far = Math.max(far, Math.abs((positions[i] - middle[0]) * axis[0] + (positions[i + 1] - middle[1]) * axis[1] + (positions[i + 2] - middle[2]) * axis[2]));
  return far;
}

// Along which line the clay is being drawn (`pull` above 0) or pushed, and how
// far it still gives that way. `ends`: how much of it each hand does.
function drawn(positions, contacts, middle, longest) {
  const [a, b] = handsOf(positions, contacts);
  const from = b ? a : { point: middle, move: [0, 0, 0] };
  const to = b ?? a;
  const between = sub(to.point, from.point);
  const apart = Math.hypot(...between);
  if (apart < NEAREST) return null;
  const axis = scale(between, 1 / apart);
  const pull = dot(sub(to.move, from.move), axis);
  // One hand pushing on its own makes a dent, not a pancake.
  if (!b && pull < 0) return null;
  const length = lengthAlong(positions, middle, axis);
  const give = pull > 0 ? 1 - smoothstep(longest * 0.72, longest, length) : smoothstep(...FLATTEST, Math.min(length, apart));
  const factor = 1 + clamp((pull * give * (b ? BETWEEN_HANDS : FROM_THE_MIDDLE)) / apart, -MOST, MOST);
  // What the clay will not give, the fingers do not take from its skin either.
  const refused = scale(axis, pull * (1 - give));
  const ends = new Map(b ? [[a.hand, scale(refused, -0.5)], [b.hand, scale(refused, 0.5)]] : [[a.hand, refused]]);
  return { axis, factor, ends };
}

// Any two directions square to the axis, and to each other.
function squareTo(axis) {
  const wide = normalize(cross(axis, Math.abs(axis[1]) < 0.8 ? [0, 1, 0] : [1, 0, 0]));
  return { wide, narrow: cross(axis, wide) };
}

// The same, but `wide` is the way the clay is widest.
function acrossFrom(positions, middle, axis) {
  const { wide: u, narrow: v } = squareTo(axis);
  let [uu, vv, uv] = [0, 0, 0];
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i] - middle[0], positions[i + 1] - middle[1], positions[i + 2] - middle[2]];
    const a = x * u[0] + y * u[1] + z * u[2];
    const b = x * v[0] + y * v[1] + z * v[2];
    uu += a * a;
    vv += b * b;
    uv += a * b;
  }
  const angle = Math.atan2(2 * uv, uu - vv) / 2;
  const wide = add(scale(u, Math.cos(angle)), scale(v, Math.sin(angle)));
  return { wide, narrow: cross(axis, wide), share: widestShare((uu + vv - Math.hypot(uu - vv, 2 * uv)) / (uu + vv)) };
}

// How much the widest direction gets of clay that spreads. `even` is 1 when both
// directions are equal, and then it is half; less and less the more they differ,
// so pressing from all around makes the clay rounder.
const widestShare = (even) => (even * even) / 2;

// The same clay, `factor` times as long along the axis. `room`: how the rest of
// it makes up for that, both ways alike unless one gets a smaller `share`.
function drawOut(positions, middle, axis, factor, room) {
  const { wide, narrow, share } = room;
  const widest = factor ** -share;
  const [along, more, less] = [factor - 1, widest - 1, 1 / (factor * widest) - 1];
  const drawnOut = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = [positions[i] - middle[0], positions[i + 1] - middle[1], positions[i + 2] - middle[2]];
    const a = (x * axis[0] + y * axis[1] + z * axis[2]) * along;
    const b = (x * wide[0] + y * wide[1] + z * wide[2]) * more;
    const c = (x * narrow[0] + y * narrow[1] + z * narrow[2]) * less;
    for (let k = 0; k < 3; k++) drawnOut[i + k] = positions[i + k] + axis[k] * a + wide[k] * b + narrow[k] * c;
  }
  return drawnOut;
}

// A flat hand flattens all of it a little, `depth` deep along `axis`. `give`: how
// far the clay can still be flattened that way, from 1 down to 0.
export function flatten(positions, axis, depth, longest) {
  const middle = centroid(positions);
  const length = lengthAlong(positions, middle, axis);
  const room = acrossFrom(positions, middle, axis);
  // It has to go somewhere, but not over the edge of the wheel.
  const give = smoothstep(...FLATTEST, length) * (1 - smoothstep(longest * 0.72, longest, lengthAlong(positions, middle, room.wide)));
  const factor = 1 - Math.min(MOST, (depth * give * UNDER_A_PALM) / (length || 1));
  return { give, positions: factor < 1 ? drawOut(positions, middle, axis, factor, room) : positions };
}

// Returns the stretched clay, and what is left for the fingers to do.
export function stretch(positions, contacts, longest) {
  const middle = centroid(positions);
  const line = drawn(positions, contacts, middle, longest);
  if (!line) return { positions, contacts };
  const { axis, factor, ends } = line;
  const stretched = drawOut(positions, middle, axis, factor, { ...squareTo(axis), share: 0.5 });
  const left = contacts.map((contact) => {
    const went = sub(at(stretched, contact.vertex), at(positions, contact.vertex));
    return { ...contact, move: sub(sub(contact.move, ends.get(contact.hand)), went) };
  });
  return { positions: stretched, contacts: left };
}
