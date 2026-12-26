// What two hands do alike. The clay turns with the shared part of their
// movement, and is shaped only by the rest.
import { smoothstep } from '../clay/geometry.js';

const DRIFT_MS = 120;
const NEAREST = 0.5;

const plus = (a, b) => [a[0] + b[0], a[1] + b[1]];
const minus = (a, b) => [a[0] - b[0], a[1] - b[1]];
const times = (a, s) => [a[0] * s, a[1] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
// 1 when two movements match, 0 when only one hand moves or they differ.
const agreement = (a, b) => smoothstep(0.2, 0.65, dot(a, b) / Math.max(dot(a, a), dot(b, b), 1e-9));

export const APART = Object.freeze({ drift: null, x: 0, y: 0, roll: 0, nearing: 0 });

// `a` and `b` are the hands' movements, `between` runs from one to the other.
// Judged from recent movement, so a tremble does not look like shaping.
export function together({ drift }, a, b, between, seconds) {
  const apart = Math.max(NEAREST, Math.hypot(between[0], between[1]));
  const along = times(between, 1 / apart);
  const across = [-along[1], along[0]];
  const ease = 1 - Math.exp((-seconds * 1000) / DRIFT_MS);
  const [slowA, slowB] = drift
    ? [plus(drift[0], times(minus(a, drift[0]), ease)), plus(drift[1], times(minus(b, drift[1]), ease))]
    : [a, b];
  const share = agreement(slowA, slowB) / 2;
  const [x, y] = times(plus(a, b), share);
  const steady = times(plus(slowA, slowB), share);
  const swing = (movement, common) => dot(minus(movement, common), across);
  const around = agreement([swing(slowB, steady), 0], [-swing(slowA, steady), 0]);
  return {
    drift: [slowA, slowB],
    x,
    y,
    roll: (around * (swing(b, [x, y]) - swing(a, [x, y]))) / apart,
    nearing: Math.max(0, -dot(minus(b, a), along)),
  };
}
