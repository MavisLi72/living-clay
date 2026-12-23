// Whether a hand has closed on something: all its fingers, or just a pinch.
// Letting go is judged from how tight this grip was, so relaxing is enough.
import { RELAXED as NO_PINCH, nextPinch } from './pinch.js';

const CLOSE = 0.8;
const OPENED = 0.86;
const LOOSER = 0.32;
const LOOSEST = 0.92;
const LET_GO_MS = 70;
const NEAT = 1;
const HESITATE_MS = 130;

export const RELAXED = Object.freeze({ kind: null, armed: false, tightest: 1, openSince: 0, easing: false, pinch: NO_PINCH, pinchedAt: 0 });

// `kind` is null, 'pinch', or 'hand'. A pinch that closes further becomes a hand.
// A pointing hand has most fingers folded, but it is not holding anything.
export function nextGrip(state, { closed: folded, pinch, spare = NEAT, pointing = false }, now) {
  const closed = pointing ? 1 : folded;
  const pinching = nextPinch(state.pinch, pinch, now);
  if (state.kind === 'hand') return holding(state, closed, now);
  // A new hand must be seen open before it can take hold of anything.
  const armed = state.armed || closed > OPENED;
  if (armed && closed < CLOSE) return { ...RELAXED, kind: 'hand', armed, tightest: closed };
  if (state.kind === 'pinch') return pinching.pinched ? { ...state, pinch: pinching, easing: pinching.easing } : { ...RELAXED, armed, pinch: pinching };
  if (!pinching.pinched || !armed) return { ...RELAXED, armed, pinch: pinching };
  // Thumb and finger also meet on the way to a full grip, so unless the other
  // fingers are clearly staying out of it, wait and see.
  const pinchedAt = state.pinchedAt || now;
  const sure = spare > NEAT || now - pinchedAt >= HESITATE_MS;
  return { ...RELAXED, kind: sure ? 'pinch' : null, armed, pinch: pinching, pinchedAt };
}

function holding(state, closed, now) {
  const tightest = Math.min(state.tightest, closed);
  const limit = Math.min(LOOSEST, Math.max(OPENED, tightest + LOOSER));
  if (closed < limit) return { ...state, tightest, openSince: 0 };
  const openSince = state.openSince || now;
  return now - openSince < LET_GO_MS ? { ...state, tightest, openSince } : { ...RELAXED, armed: true };
}
