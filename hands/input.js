// Decides what each hand is for. On the clay a whole hand kneads; on a button a
// pinch presses; on the wheel a pinch turns it; and when glazing,
// a pointing finger paints.
import { isPointing } from './gestures.js';
import { RELAXED, nextGrip } from './grip.js';
import { isOpen, nextPinch } from './pinch.js';
import { EDGE_REACH, Kneader } from './kneader.js';
import { FIST, PADS, TIPS, readPose } from './pose.js';

const BRUSH_LINGER_MS = 110;
const SLIDE_BACK_MS = 120;
const FOUND_MS = 900;
const TOGETHER = 0.36;

export class HandInput {
  #hands = new Map();
  #lost = [];

  constructor(studio, tools) {
    this.studio = studio;
    this.tools = tools;
    this.kneader = new Kneader(studio, tools);
    tools.onReleaseAll = () => this.kneader.letGoAll();
  }

  clear() {
    for (const id of this.#hands.keys()) this.#drop(id);
    this.#hands.clear();
    this.#lost = [];
    this.kneader.letGoAll();
    this.tools.kneading = false;
  }

  // A fist is easily lost from sight. One that turns up again where it was,
  // still closed, goes on with what it was doing.
  #found({ id, pose, size }, now) {
    if (this.#hands.has(id)) return;
    this.#lost = this.#lost.filter(({ at }) => now - at < FOUND_MS);
    const before = this.#lost.find(({ x, y }) => Math.hypot(x - pose.palm.x, y - pose.palm.y) < size * 1.5);
    if (!before) return;
    this.#lost = this.#lost.filter((lost) => lost !== before);
    const state = this.#stateOf(id);
    state.grip = { ...RELAXED, armed: true };
  }

  #stateOf(id) {
    if (!this.#hands.has(id))
      this.#hands.set(id, { grip: RELAXED, by: null, over: null, slider: null, trail: [], pointing: false, pointedAt: -Infinity });
    return this.#hands.get(id);
  }

  #drop(id) {
    this.#hands.get(id)?.over?.classList.remove('hand-over');
    this.kneader.letGo(id);
    this.tools.release(id, { dropped: true });
    this.tools.release(`${id}:brush`, { dropped: true });
  }

  get #kneadable() {
    return this.studio.scene === 'shape' && !this.studio.dry && !this.studio.busy && !dialogOpen();
  }

  // `seen`: [{ id, points (screen pixels), view (metres), world, near, size }].
  // Returns what to draw for each hand: { x, y, state, touches }.
  update(seen, now, seconds) {
    const hands = seen.map((hand) => ({ ...hand, pose: readPose(hand) }));
    const present = new Set(hands.map(({ id }) => id));
    for (const id of this.#hands.keys()) {
      if (present.has(id)) continue;
      if (this.kneader.holds(id)) this.#lost = [...this.#lost, { at: now, ...this.#hands.get(id).palm }];
      this.#drop(id);
      this.#hands.delete(id);
    }
    const marks = hands.map((hand) => this.#one(hand, now));
    const free = this.#kneadable ? this.#paddles(hands) : [];
    this.kneader.update(hands, free, seconds, now);
    this.tools.kneading = this.kneader.busy;
    return marks.map((mark, i) => (this.kneader.touching(hands[i].id) ? touching(hands[i], 'press', PADS) : mark));
  }

  // Hands that may push the clay: open ones, and a closed one that has missed
  // it while the other hand is at work or closing in from the other side. A lone fist in empty space does nothing.
  #paddles(hands) {
    const closed = ({ id, pose }) => this.#stateOf(id).grip.kind === 'hand' || pose.closed < FIST;
    const { x, top, bottom, left, right } = this.studio.stage.screenBox();
    // Beside the clay, not resting somewhere below it or away from it.
    const beside = ({ pose: { palm }, size }) => palm.y > top - size && palm.y < bottom && palm.x > left - size * 3 && palm.x < right + size * 3;
    const across = (a, b) => (a.pose.palm.x - x) * (b.pose.palm.x - x) < 0 && beside(a) && beside(b);
    return hands.filter(({ id }) => this.tools.toolOf(id) !== 'wheel' && !this.kneader.holds(id)).flatMap((hand) => {
      if (!closed(hand)) return this.#stateOf(hand.id).grip.kind ? [] : [hand];
      const partner = hands.find((other) => other !== hand && (this.kneader.busyWith(other.id) || (closed(other) && across(hand, other))));
      if (!partner) return [];
      this.tools.release(hand.id, { dropped: true });
      return [{ ...hand, partner }];
    });
  }

  #one(hand, now) {
    const { id, points, pose } = hand;
    this.#found(hand, now);
    const state = this.#stateOf(id);
    state.palm = pose.palm;
    // Let go before the filtered hand catches up. Otherwise the retreating
    // fingers and the clay's pending motion both keep pulling after release.
    const wheel = this.tools.toolOf(id) === 'wheel';
    const sculpting = this.kneader.holds(id) && state.grip.kind === 'pinch';
    if ((wheel || sculpting) && isOpen(hand.measuredPinch ?? pose.pinch)) {
      this.#letGo(id, state);
      state.grip = RELAXED;
      return { ...pose.pinchAt, state: 'open' };
    }
    // Curling spare fingers during a pull shouldn't take a new handful.
    // A deliberate fist can still switch to full-hand kneading.
    if (sculpting && pose.closed >= FIST) return this.#kneading(hand, 'pinch');
    // Once the wheel is caught, only thumb/index separation controls it.
    // Curling the other fingers must not turn this into a clay grab.
    if (wheel) {
      const pinch = nextPinch(state.grip.pinch, pose.pinch, now);
      if (dialogOpen() || !pinch.pinched) {
        this.tools.release(id, { dropped: dialogOpen() });
        state.grip = RELAXED;
        return { ...pose.pinchAt, state: 'open' };
      }
      state.grip = { ...state.grip, pinch };
      if (!pinch.openSince) this.tools.move(id, pose.pinchAt.x, pose.pinchAt.y);
      return { ...pose.pinchAt, state: 'hold' };
    }
    const before = state.grip.kind;
    state.grip = nextGrip(state.grip, { ...pose, pointing: this.#points(state, hand, now) }, now);
    const { kind } = state.grip;
    if (before && kind) return this.#keepHolding(hand, state, before, now);
    if (before) this.#letGo(id, state);

    const tip = points[8];
    const over = controlAt(pose.pinchAt) || controlAt(tip);
    if (over !== state.over) {
      state.over?.classList.remove('hand-over');
      over?.classList.add('hand-over');
      state.over = over;
    }
    if (kind) return this.#close(hand, state, kind);
    if (this.#brush(id, state, hand)) return { ...tip, state: 'paint' };
    if (!over && this.#kneadable && this.tools.canHold(pose.palm.x, pose.palm.y, EDGE_REACH)) return touching(hand, 'ready', TIPS);
    return { ...pose.pinchAt, state: 'open' };
  }

  // The hand has just closed: on a button, on the clay, or on nothing.
  #close(hand, state, kind) {
    const { id, pose } = hand;
    this.tools.release(`${id}:brush`);
    state.by = kind === 'hand' ? 'palm' : 'pinchAt';
    // A whole hand means the clay, even with a button behind it.
    if (kind === 'hand' && this.#kneadable && this.kneader.take(id, hand, kind)) return touching(hand, 'knead', TIPS);
    // Pinching presses a button. A fist that closes over one does not.
    if (state.over && (kind === 'pinch' || pose.pinch < TOGETHER)) this.#use(state, pose.pinchAt);
    // Test the visible disc before the clay's generous near-edge grab.
    else if (kind === 'pinch' && !dialogOpen() && this.tools.grabWheel(id, pose.pinchAt))
      return { ...pose.pinchAt, state: 'hold' };
    else if (this.#kneadable && this.kneader.take(id, hand, kind)) return this.#kneading(hand, kind);
    else if (!dialogOpen()) this.tools.press({ id, ...pose[state.by], kind: 'hand', reach: EDGE_REACH });
    return { ...pose[state.by], state: 'pinch' };
  }

  #kneading(hand, kind) {
    return kind === 'hand' ? touching(hand, 'knead', TIPS) : { ...hand.pose.pinchAt, state: 'knead', touches: [hand.pose.pinchAt] };
  }

  #keepHolding(hand, state, before, now) {
    const { id, pose } = hand;
    const { kind } = state.grip;
    const at = pose[state.by];
    if (this.kneader.holds(id)) {
      // A pinch that closes into a full grip takes a full handful.
      if (before === 'pinch' && kind === 'hand') this.kneader.take(id, hand, kind);
      return this.#kneading(hand, kind);
    }
    if (this.studio.scene !== 'glaze' || dialogOpen()) state.slider = null;
    const steering = !state.grip.easing;
    if (state.slider) this.#slide(state, at.x, steering, now);
    else if (steering) this.tools.move(id, at.x, at.y);
    return { ...at, state: this.tools.toolOf(id) ? 'hold' : 'pinch' };
  }

  #letGo(id, state) {
    state.slider = null;
    this.kneader.letGo(id);
    this.tools.release(id);
  }

  // Parting fingers nudge the slider before they count as letting go, so it
  // returns to where it was just before they parted.
  #slide(state, x, steering, now) {
    if (steering) {
      slide(state.slider, x);
      state.trail = [...state.trail.filter(({ at }) => now - at < SLIDE_BACK_MS), { at: now, value: state.slider.value }];
    } else if (state.trail.length) {
      state.slider.value = state.trail[0].value;
    }
  }

  #use(state, { x }) {
    const { over } = state;
    if (over.matches('input[type="range"]')) {
      state.slider = over;
      state.trail = [];
      slide(over, x);
    } else if (over.matches('input')) {
      over.focus();
    } else {
      over.click();
    }
  }

  // A finger that bends for a moment is still pointing.
  #points(state, { view }, now) {
    if (this.studio.scene !== 'glaze') return false;
    const already = now - state.pointedAt < BRUSH_LINGER_MS;
    if (isPointing(view, already)) state.pointedAt = now;
    state.pointing = now - state.pointedAt < BRUSH_LINGER_MS;
    return state.pointing;
  }

  #brush(id, state, { points }) {
    const brush = `${id}:brush`;
    const tip = points[8];
    const painting = this.studio.scene === 'glaze' && !state.over && state.pointing && !dialogOpen();
    if (!painting) this.tools.release(brush);
    else if (this.tools.toolOf(brush)) this.tools.move(brush, tip.x, tip.y);
    else this.tools.press({ id: brush, x: tip.x, y: tip.y, kind: 'brush' });
    return painting;
  }
}

const touching = ({ points, pose }, state, joints) => ({ ...pose.palm, state, touches: joints.map((joint) => points[joint]) });

const dialogOpen = () => Boolean(document.querySelector('dialog[open]'));

export function controlAt({ x, y }) {
  const control = document.elementFromPoint(x, y)?.closest('button, input');
  return control && !control.disabled ? control : null;
}

function slide(slider, x) {
  const { left, width } = slider.getBoundingClientRect();
  const inset = 14;
  const share = (x - left - inset) / Math.max(1, width - inset * 2);
  slider.value = Math.round(Math.min(1, Math.max(0, share)) * 100);
}
