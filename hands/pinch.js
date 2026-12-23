// Whether a hand is pinching, from how far its thumb and index finger are apart.
// Real pinches read 0.05–0.2 and relaxed hands about 0.4, so letting go is
// judged from how tight this grip was, not from how wide the hand opens.
const CLOSE = 0.3;
const OPENED = 0.36;
const LOOSER = 0.24;
const LOOSEST = 0.48;
const EASING = 0.13;
const LET_GO_MS = 70;

export const RELAXED = Object.freeze({ pinched: false, armed: false, easing: false, tightest: 1, openSince: 0 });

export const isOpen = (ratio) => ratio > OPENED;

// `easing`: the fingers are on their way open and should not steer any more.
export function nextPinch(state, ratio, now) {
  if (!state.pinched) {
    if (state.armed && ratio < CLOSE) return { ...RELAXED, pinched: true, tightest: ratio };
    // A new hand must be seen open before it can press anything.
    return { ...RELAXED, armed: state.armed || isOpen(ratio) };
  }
  const tightest = Math.min(state.tightest, ratio);
  const limit = Math.min(LOOSEST, Math.max(OPENED, tightest + LOOSER));
  if (ratio < limit) return { ...state, tightest, openSince: 0, easing: ratio > Math.max(CLOSE, tightest + EASING) };
  const openSince = state.openSince || now;
  if (now - openSince < LET_GO_MS) return { ...state, tightest, openSince, easing: true };
  return { ...RELAXED, armed: true };
}
