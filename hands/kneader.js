// Hands on the clay. A hand that closes over it takes hold with every fingertip
// and the palm; a hand held edge-on pushes like a paddle. Two hands work
// together: filter out shared motion so a drifting pair cannot rotate the clay.
import { at, smoothstep, volume } from '../clay/geometry.js';
import { knead, overlap, press } from '../clay/knead.js';
import { keepWhole, PINCH_REACH } from '../clay/sculpt.js';
import { rub, settle } from '../clay/smooth.js';
import { squeezing, takeUp } from './hold.js';
import { FLAT, TIPS } from './pose.js';
import { APART, together } from './together.js';

const FINGER = 0.26;
const PALM = 0.5;
const PINCH = 0.36;
export const EDGE_REACH = 46;
const SOFT_MS = 30;
const STIFF_MS = 70;
// A pinch already follows filtered fingertips. Give it less additional lag
// than a whole handful, while keeping the difference between stiff and soft.
const PINCH_STIFF_MS = 26;
const PINCH_SOFT_MS = 16;
const MOST_OWED = 0.3;
const ARRIVED = 0.004;
const STILL = 0.012;
const SETTLE_MS = 260;
const GATHER = 0.7;
const DIG = 0.45;
const DRAWN_OUT = 0.3;
const PRESSED = 0.12;
const RUB = 0.62;
const RUB_MS = 180;
const SLUMP_MS = 300;
const PUSH = 1.5;
const PUSH_SLACK = 0.035;
const EDGE_ON = 0.55;
const NOT_EDGE_ON = 0.7;
const TOUCHING = 0.02;
const JUMPED = 0.8;
const REST_MS = 700;
const MISREAD_MS = 160;
const FIST_OPENS = [0.6, 0.78];

const plus = (a, b) => a.map((n, i) => n + b[i]);
const minus = (a, b) => a.map((n, i) => n - b[i]);
const times = (a, s) => a.map((n) => n * s);
const dot = (a, b) => a.reduce((sum, n, i) => sum + n * b[i], 0);
const size = (a) => Math.hypot(...a);
const unit = (a) => times(a, 1 / (size(a) || 1));

export class Kneader {
  #holds = new Map();
  #pads = new Map();
  #lastBusy = -Infinity;
  #slumpUntil = -Infinity;
  #pair = APART;
  #pressed = 0;

  constructor(studio, tools) {
    Object.assign(this, { studio, tools, stage: studio.stage });
  }

  get busy() {
    return this.#holds.size > 0 || [...this.#pads.values()].some(({ touching }) => touching);
  }

  holds(id) {
    return this.#holds.has(id);
  }

  touching(id) {
    return Boolean(this.#pads.get(id)?.touching);
  }

  busyWith(id) {
    return this.holds(id) || this.touching(id);
  }

  // Take hold with whatever part of the hand is over the clay.
  take(id, hand, kind) {
    const { studio, stage } = this;
    const grips = this.#reach(hand, kind);
    if (!grips) return false;
    this.#pads.delete(id);
    this.#holds.set(id, { grips, near: hand.near, from: null, reached: 0, squeeze: takeUp(kind, hand.pose), rubUntil: -Infinity });
    studio.startStroke();
    studio.sound.touch(0.6, this.#pan(hand.pose.palm.x));
    stage.push(0, -0.25);
    stage.spin.set(0, 0);
    return true;
  }

  // The clay under each part of the hand. At the edge that may be one finger.
  #reach(hand, kind) {
    const spots = kind === 'pinch'
      ? [{ part: 'pinch', ...hand.pose.pinchAt, radius: PINCH, reach: EDGE_REACH }]
      : [{ part: 'palm', ...hand.pose.palm, radius: PALM, reach: EDGE_REACH },
        ...TIPS.map((tip) => ({ part: tip, ...hand.points[tip], radius: FINGER, reach: 0 }))];
    const grips = spots.flatMap(({ part, x, y, radius, reach }) => {
      const hit = this.tools.hit(x, y, reach);
      if (!hit) return [];
      const place = this.#place(hand, part);
      return [{ part, vertex: hit.vertex, radius, place, still: place, movedAt: -Infinity, owed: [0, 0, 0] }];
    });
    return grips.length ? grips : null;
  }

  // The next squeeze takes the clay that is under the fingers now.
  #again(hold, hand, now) {
    const grips = this.#reach(hand, hold.squeeze.kind);
    if (!grips) return;
    Object.assign(hold, { grips, rubUntil: now + RUB_MS });
    this.studio.startStroke();
    this.studio.sound.touch(0.35, this.#pan(hand.pose.palm.x));
  }

  letGo(id) {
    const hold = this.#holds.get(id);
    if (!hold) return;
    this.#holds.delete(id);
    if (hold.squeeze.kind === 'pinch' && !this.busy) this.#slumpUntil = -Infinity;
    if (hold.reached > DRAWN_OUT) this.tools.onPractice?.('pull');
  }

  letGoAll() {
    this.#slumpUntil = -Infinity;
    this.#holds.clear();
    this.#pads.clear();
    this.#report();
    this.studio.endGesture('knead');
  }

  // What the hands did together, told as soon as they come away.
  #report() {
    if (this.#pressed > PRESSED) this.tools.onPractice?.('squeeze');
    this.#pressed = 0;
  }

  // `hands`: every hand in view. `free`: those that may push as paddles.
  update(hands, free, seconds, now) {
    for (const id of [...this.#holds.keys(), ...this.#pads.keys()])
      if (!hands.some((hand) => hand.id === id)) {
        this.letGo(id);
        this.#pads.delete(id);
      }
    this.#feel(free, seconds, now);
    const moves = this.#follow(hands, seconds, now);
    this.#filterDrift(moves, seconds);
    this.#work(moves, seconds, now);
    if (this.busy) this.#lastBusy = now;
    else this.#report();
    // Kneading with short breaks is one piece of work, and one step back.
    if (now - this.#lastBusy > REST_MS) {
      this.#lastBusy = Infinity;
      this.studio.endGesture('knead');
    }
  }

  // Where a part of the hand is: across the picture, and in front of the palm.
  #place(hand, part) {
    const { unitsPerPixel } = this.stage;
    const { x, y } = part === 'palm' ? hand.pose.palm : part === 'pinch' ? hand.pose.pinchAt : hand.points[part];
    const depth = typeof part === 'number' ? hand.pose.depths[part] * hand.size * unitsPerPixel * DIG : 0;
    return [x * unitsPerPixel, -y * unitsPerPixel, depth];
  }

  // What each hand did since the last frame.
  #follow(hands, seconds, now) {
    return hands.flatMap((hand) => {
      const hold = this.#holds.get(hand.id);
      const pad = this.#pads.get(hand.id);
      if (!hold && (!pad?.touching || pad.unsure)) return [];
      const palm = this.#place(hand, 'palm');
      const before = (hold ?? pad).palm ?? palm;
      const moved = minus(palm, before);
      Object.assign(hold ?? pad, { palm });
      if (!hold) return [{ id: hand.id, pad, firm: pad.firm, palm: minus(moved, times(pad.normal, dot(moved, pad.normal))), parts: [] }];
      const deeper = this.#pushed(hold, hand);
      hold.squeeze = squeezing(hold.squeeze, hand.pose, seconds);
      hold.from ??= palm;
      hold.reached = Math.max(hold.reached, size(minus(palm, hold.from)));
      if (hold.squeeze.squeezed) this.tools.onPractice?.('knead');
      if (hold.squeeze.again) this.#again(hold, hand, now);
      const { firm } = hold.squeeze;
      const parts = hold.grips.map((grip) => {
        const place = this.#place(hand, grip.part);
        const own = minus(minus(place, grip.place), moved);
        Object.assign(grip, { place });
        return { grip, firm, move: plus(plus(moved, fingerWork(own, minus(place, palm))), [0, 0, deeper]) };
      });
      return [{ id: hand.id, hold, firm, palm: moved, parts }];
    });
  }

  // Leaning toward the screen pushes the clay in; leaning back draws it out.
  #pushed(hold, { near }) {
    const change = near - hold.near;
    if (Math.abs(change) < PUSH_SLACK) return 0;
    const step = (change - Math.sign(change) * PUSH_SLACK) * 0.2;
    hold.near += step;
    return -step * PUSH;
  }

  // Keep only relative movement for shaping. The wheel owns rotation.
  #filterDrift(moves, seconds) {
    if (moves.length !== 2) {
      this.#pair = APART;
      return;
    }
    const [a, b] = moves;
    const [from, to] = moves.map(({ hold, pad }) => (hold ?? pad).palm);
    this.#pair = together(this.#pair, a.palm, b.palm, minus(to, from), seconds);
    // Hands that open and draw back together are leaving, not turning it.
    const firm = Math.min(a.firm, b.firm);
    const [x, y, roll] = [this.#pair.x, this.#pair.y, this.#pair.roll].map((n) => n * firm);
    if (a.hold && b.hold) this.#pressed += this.#pair.nearing / 2;
    if (Math.abs(x) + Math.abs(y) + Math.abs(roll) < 1e-5) return;
    const middle = times(plus(from, to), 0.5);
    for (const { parts } of moves) for (const part of parts) {
      const [px, py] = minus(part.grip.place, middle);
      part.move = minus(part.move, [x - roll * py, y + roll * px, 0]);
    }
    this.studio.wake();
  }

  // Everything done to the clay in one frame, then what must stay true of it.
  #work(moves, seconds, now) {
    if (!this.busy && now > this.#slumpUntil) return;
    const { studio, stage } = this;
    const { positions: before } = studio.clay;
    const contacts = this.#knead(moves, seconds, now);
    this.#press(seconds, now);
    this.#rub(now);
    this.#slump(now);
    if (studio.clay.positions === before) return;
    const positions = keepWhole(studio.mesh, before, studio.clay.positions);
    studio.set({ positions });
    for (const { grip } of contacts) grip.owed = minus(grip.owed, stage.toView(minus(at(positions, grip.vertex), at(before, grip.vertex))));
  }

  #knead(moves, seconds, now) {
    const { studio, stage } = this;
    const singlePinch = moves.length === 1 && moves[0].hold?.squeeze.kind === 'pinch';
    const stiff = singlePinch ? PINCH_STIFF_MS : STIFF_MS;
    const soft = singlePinch ? PINCH_SOFT_MS : SOFT_MS;
    const share = 1 - Math.exp((-seconds * 1000) / (stiff + (soft - stiff) * studio.softness));
    const contacts = [];
    for (const { id: hand, parts } of moves) for (const { grip, move, firm } of parts) {
      if (size(minus(grip.place, grip.still)) > STILL) Object.assign(grip, { still: grip.place, movedAt: now });
      const owed = plus(grip.owed, times(move, firm));
      // A hand at rest is at rest: noise must not keep working the clay.
      grip.owed = now - grip.movedAt > SETTLE_MS ? [0, 0, 0] : times(owed, Math.min(1, MOST_OWED / (size(owed) || 1)));
      contacts.push({ grip, hand, vertex: grip.vertex, radius: grip.radius, move: stage.toClay(stage.vector(times(grip.owed, share))) });
    }
    if (!contacts.some(({ grip }) => size(grip.owed) > ARRIVED)) return contacts;
    const before = studio.clay.positions;
    studio.record('knead');
    const positions = knead(studio.mesh, before, (shape) => stage.normalsOf(shape), contacts, singlePinch ? PINCH_REACH : undefined);
    studio.set({ positions });
    const most = Math.max(...contacts.map(({ vertex }) => size(minus(at(positions, vertex), at(before, vertex)))));
    this.#felt(most, seconds, moves.length, now);
    return contacts;
  }

  #rub(now) {
    const { studio } = this;
    const { positions } = studio.clay;
    const spots = [...this.#holds.values()].flatMap(({ rubUntil, grips }) =>
      (now < rubUntil ? grips.filter(({ part }) => part === 'palm' || part === 12) : []).map(({ vertex }) => ({ point: at(positions, vertex), radius: RUB })));
    if (spots.length) studio.set({ positions: rub(studio.mesh, positions, spots) });
  }

  // Clay goes on settling for a moment after it was last moved.
  #slump(now) {
    if (now > this.#slumpUntil) return;
    const { studio } = this;
    const { positions } = studio.clay;
    const settled = settle(studio.mesh, positions, volume(positions, studio.mesh.index));
    if (settled !== positions) studio.set({ positions: settled });
  }

  #felt(distance, seconds, hands, now) {
    const { studio } = this;
    this.#slumpUntil = now + SLUMP_MS;
    studio.knead(distance / hands);
    studio.sound.work(distance / seconds / 3, 0);
  }

  // Work out which hands are paddles, and where they are.
  #feel(free, seconds, now) {
    for (const hand of free) {
      const { pose, id, partner } = hand;
      const known = this.#pads.get(id);
      const edgeOn = pose.closed > FLAT && pose.facing < (known ? NOT_EDGE_ON : EDGE_ON);
      if (!edgeOn && !partner) {
        // One misread moment is not a hand taken away, but nor does it push.
        if (known?.touching && now - known.seenAt < MISREAD_MS) this.#pads.set(id, { ...known, reach: 0, palm: null, unsure: true });
        else this.#pads.delete(id);
        continue;
      }
      const paddle = this.#paddle(hand, known, seconds);
      const reach = overlap(this.studio.clay.positions, this.#inClay(paddle));
      // A hand has to come from outside: one that appears inside waits.
      const outside = reach < TOUCHING * 3;
      const engaged = reach < JUMPED && (known?.engaged || outside);
      const touching = engaged && reach > -TOUCHING;
      if (touching && !known?.touching) {
        this.studio.startStroke();
        this.studio.sound.touch(0.5, this.#pan(pose.palm.x));
      }
      this.#pads.set(id, { ...paddle, palm: known?.palm, reach, engaged, touching, seenAt: now, firm: partner ? 1 - smoothstep(...FIST_OPENS, pose.closed) : 1 });
    }
    for (const id of this.#pads.keys()) if (!free.some((hand) => hand.id === id)) this.#pads.delete(id);
  }

  // A fist pushes toward the other hand, a flat hand the way it faces.
  #paddle({ pose, size: palmPixels, partner }, known, seconds) {
    const { stage } = this;
    const palm = stage.onPlane(pose.palm.x, pose.palm.y);
    const length = palmPixels * stage.unitsPerPixel;
    const inward = unit(minus(partner ? stage.onPlane(partner.pose.palm.x, partner.pose.palm.y) : stage.middle(), palm));
    const facing = dot(pose.normal, inward) < 0 ? times(pose.normal, -1) : pose.normal;
    // A palm presses the way it faces. The side of a hand cuts a groove.
    const flat = partner ? 0 : smoothstep(0.35, 0.75, dot(facing, inward));
    const wanted = unit(plus(times(facing, 0.65 * flat), times(inward, 1 - 0.65 * flat)));
    const normal = known ? unit(plus(times(known.normal, 1), times(minus(wanted, known.normal), 1 - Math.exp(-seconds * 10)))) : wanted;
    const straight = minus(pose.along, times(normal, dot(pose.along, normal)));
    const along = size(straight) > 0.2 ? unit(straight) : [0, 1, 0];
    // The flat of the hand reaches from the wrist to the middle of the fingers.
    const centre = plus(plus(palm, times(along, partner ? 0 : length * 0.3)), times(normal, length * 0.14));
    return { centre, normal, along, length: partner ? 0.1 : length * 1.3, radius: partner ? 0.5 : 0.34 + 0.24 * flat };
  }

  #inClay(paddle) {
    const { stage } = this;
    const turn = (vector) => stage.toClay(stage.vector(vector));
    return { ...paddle, centre: stage.clayPoint(paddle.centre), normal: turn(paddle.normal), along: turn(paddle.along) };
  }

  #press(seconds, now) {
    const { studio, stage } = this;
    const share = 1 - Math.exp((-seconds * 1000) / (STIFF_MS + (SOFT_MS - STIFF_MS) * studio.softness));
    for (const pad of this.#pads.values()) {
      if (!pad.touching || pad.reach < ARRIVED) continue;
      const { positions } = studio.clay;
      const pushed = press(studio.mesh, positions, stage.normalsOf(positions), { ...this.#inClay(pad), share });
      if (!pushed.deepest) continue;
      studio.record('knead');
      studio.set({ positions: pushed.positions });
      this.#pressed += pushed.deepest;
      this.#felt(pushed.deepest, seconds, 1, now);
    }
  }

  #pan(x) {
    return (x / this.stage.view.width) * 1.4 - 0.7;
  }
}

// Closing fingers gather clay, though not all the way to the palm. Opening ones
// would push it out just as far, but by then the hold is no longer firm; as long
// as it is, a tremble in and out leaves nothing behind.
function fingerWork(own, fromPalm) {
  const reach = size(fromPalm);
  if (reach < 1e-6) return own;
  const out = times(fromPalm, 1 / reach);
  return minus(own, times(out, dot(own, out) * (1 - GATHER)));
}
