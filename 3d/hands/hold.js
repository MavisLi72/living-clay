// How firmly a hand holds from moment to moment. A kneading hand squeezes,
// loosens, and squeezes again without ever letting go.
import { smoothstep } from '../clay/geometry.js';

const LOOSENED = [0.06, 0.2];
const REGRIP_MS = 400;
const TURNED = 0.05;
const LOOSE_ENOUGH = 0.12;
const SQUEEZED = 0.12;
// A hand has to be open before it can take hold.
const OPEN = 0.95;

const tightness = (kind, { pinch, closed }) => (kind === 'pinch' ? pinch : closed);

export function takeUp(kind, pose) {
  const now = tightness(kind, pose);
  return { kind, tightest: now, narrow: now, wide: Math.max(now, OPEN), opening: false, firm: 1, again: false, squeezed: false };
}

// `firm` is 0 while the fingers open: they slide off instead of dragging clay.
// A hand that merely stays looser has a hold again in a moment. `squeezed` is
// true as a squeeze ends, `again` as a loosened hand starts the next one.
export function squeezing(before, pose, seconds) {
  const state = { ...before, again: false, squeezed: false };
  const now = tightness(state.kind, pose);
  const crept = state.tightest + (now - state.tightest) * (1 - Math.exp((-seconds * 1000) / REGRIP_MS));
  const tightest = Math.min(now, crept);
  const firm = 1 - smoothstep(...LOOSENED, now - tightest);
  if (!state.opening) {
    const narrow = Math.min(state.narrow, now);
    const opening = now > narrow + TURNED;
    const squeezed = opening && state.kind === 'hand' && state.wide - narrow > SQUEEZED;
    return { ...state, tightest, firm, narrow, opening, squeezed, wide: opening ? now : Math.max(state.wide, now) };
  }
  const wide = Math.max(state.wide, now);
  if (now > wide - TURNED) return { ...state, tightest, firm, wide };
  return { ...state, tightest, firm, wide, opening: false, narrow: now, again: wide - state.narrow > LOOSE_ENOUGH };
}
