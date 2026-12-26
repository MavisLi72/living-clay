// What a press does, for a mouse, a finger, or a pinching hand alike. A press
// picks one tool; the tool follows that pointer until it lets go.
import { add, at, dot, raycast, scale, sub } from './clay/geometry.js';
import { BRUSH_RADIUS, DAB_SPACING, MAX_DABS, makeDab } from './clay/glaze.js';
import { pull, takeHold } from './clay/sculpt.js';

const LONGEST_STEP = 0.09;
const MOST_STEPS = 5;
const ARRIVED_PX = 1.2;
const MOVED_PX = 2.5;
const SETTLE_MS = 260;
const SOFT_MS = 28;
const STIFF_MS = 65;
const TAP_MS = 350;
const DRIP_EVERY = 0.75;

export class Tools {
  #active = new Map();
  #drips = [];
  #wet = 0;
  turned = false;
  // True while whole hands are working the clay, which happens outside of here.
  kneading = false;

  constructor(studio, { intensity, color }) {
    this.studio = studio;
    this.stage = studio.stage;
    this.intensity = intensity;
    this.color = color;
    studio.releaseTools = () => this.releaseAll();
  }

  get busy() {
    return this.kneading || this.#active.size > 0;
  }

  toolOf(id) {
    return this.#active.get(id)?.name ?? null;
  }

  // The clay under a screen point, or the nearest edge within `reach` pixels.
  hit(x, y, reach = 0) {
    const { positions } = this.studio.clay;
    const cast = (px, py) => {
      const { origin, direction } = this.stage.clayRay(px, py);
      return raycast(positions, this.studio.mesh.index, origin, direction);
    };
    const bounds = this.stage.screenBounds();
    if (x < bounds.left - reach || x > bounds.right + reach || y < bounds.top - reach || y > bounds.bottom + reach) return null;
    const direct = cast(x, y);
    if (direct || !reach) return direct;
    const box = this.stage.screenBox();
    const [dx, dy] = [box.x - x, box.y - y];
    const length = Math.hypot(dx, dy) || 1;
    for (let step = 6; step <= reach; step += 6) {
      const near = cast(x + (dx / length) * step, y + (dy / length) * step);
      if (near) return near;
    }
    return null;
  }

  // Which tool a press here would pick, without picking it.
  preview(x, y, kind = 'mouse', reach = 10) {
    const { studio } = this;
    if (studio.busy || studio.scene === 'start' || studio.scene === 'firing') return null;
    if (studio.dry) return this.#nearDroplet(x, y) ? 'water' : 'turn';
    if (studio.scene === 'glaze') {
      if (kind === 'brush') return this.hit(x, y) ? 'paint' : null;
      return kind !== 'hand' && this.hit(x, y) ? 'paint' : 'turn';
    }
    if (studio.scene === 'fired') return this.hit(x, y) ? 'greet' : 'turn';
    if (!this.hit(x, y, studio.scene === 'shape' ? reach : 0)) {
      return studio.scene === 'kiln' && this.#nearKiln(x, y) ? 'fire' : 'turn';
    }
    return studio.scene === 'shape' ? 'pull' : 'carry';
  }

  // Whether a hand here would take hold of something rather than turn it.
  canHold(x, y, reach) {
    return !['turn', null].includes(this.preview(x, y, 'hand', reach));
  }

  #nearDroplet(x, y) {
    const drop = this.stage.toScreen(this.studio.droplet.position);
    return Math.hypot(drop.x - x, drop.y - y) < 58;
  }

  #nearKiln(x, y) {
    const mouth = this.stage.toScreen(this.studio.kiln.mouth);
    const reach = 0.85 / this.stage.unitsPerPixel;
    return Math.abs(mouth.x - x) < reach && Math.abs(mouth.y - y) < reach * 1.1;
  }

  // Hit-test once. The pinch owns the wheel until it opens or tracking ends,
  // even when the fingers cross the clay or leave the rim.
  grabWheel(id, { x, y }) {
    const { stage, studio } = this;
    if (studio.busy || studio.carried || this.busy || ['start', 'firing', 'toss'].includes(studio.scene)) return false;
    if (!stage.onWheel(x, y) || this.hit(x, y)) return false;
    stage.spin.set(0, 0);
    const radiansPerPixel = stage.unitsPerPixel * 0.62;
    let startX = x;
    let turning = false;
    let travelled = 0;
    this.#active.set(id, {
      name: 'wheel', x, y,
      follow: (tool, seconds) => {
        // Ignore the initial tremor once. Don't add a dead zone every time
        // the hand slows down or changes direction.
        if (!turning) {
          const dx = tool.x - startX;
          if (Math.abs(dx) <= 5) return;
          startX += Math.sign(dx) * 5;
          turning = true;
        }
        // Follow the total drag, so fast frames never lose part of a swipe.
        const remaining = (tool.x - startX) * radiansPerPixel - travelled;
        if (Math.abs(remaining) < 0.0001) return;
        const eased = remaining * (1 - Math.exp(-seconds / 0.034));
        const limit = 7 * seconds;
        const yaw = Math.max(-limit, Math.min(limit, eased));
        stage.turn(yaw, 0);
        travelled += yaw;
        studio.wake();
      },
      end: (_, dropped) => {
        if (!dropped && Math.abs(travelled) > 0.25) {
          this.turned = true;
          this.onPractice?.('turn');
        }
      },
    });
    studio.wake();
    return true;
  }

  press({ id, x, y, kind, reach }) {
    this.release(id);
    const name = kind === 'brush' && this.studio.scene === 'glaze' ? 'paint' : this.preview(x, y, kind, reach);
    if (kind === 'hand' && name === 'turn') return null;
    // One thing is carried by one hand at a time.
    if (!name || (this.studio.carried && ['carry', 'water', 'fire'].includes(name))) return null;
    const start = { x, y, at: performance.now() };
    const tool = kind === 'hand' && name === 'greet'
      ? { end: (_, dropped) => { if (!dropped) this.studio.greet(); } }
      : this.#make(name, start, { id, reach });
    if (tool) this.#active.set(id, { name, x, y, ...tool });
    this.studio.wake();
    return tool ? name : null;
  }

  move(id, x, y) {
    const tool = this.#active.get(id);
    if (tool) Object.assign(tool, { x, y });
  }

  release(id, { dropped = false } = {}) {
    const tool = this.#active.get(id);
    if (!tool) return;
    this.#active.delete(id);
    tool.end?.(tool, dropped);
    this.studio.wake();
  }

  releaseAll() {
    for (const id of [...this.#active.keys()]) this.release(id, { dropped: true });
    this.#drips = [];
    this.onReleaseAll?.();
  }

  frame(seconds, now) {
    for (const tool of this.#active.values()) tool.follow?.(tool, seconds);
    this.stage.holdFraming = this.kneading || [...this.#active.values()].some(({ name }) => name === 'pull');
    this.#runDrips(now);
  }

  #pan(x) {
    return (x / this.stage.view.width) * 1.4 - 0.7;
  }

  #make(name, start, { id, reach }) {
    if (name === 'pull') return this.#pull(start, id, reach);
    if (name === 'turn' || name === 'greet') return this.#turn(start, name === 'greet');
    if (name === 'paint') return this.#paint(start, id);
    if (name === 'fire') return { end: (_, dropped) => dropped || this.studio.fire() };
    return this.#carry(start, name === 'water');
  }

  // The spot that was grabbed keeps heading for the fingers until it is there.
  // Stiff clay takes longer to arrive, but it never slips out of the grip.
  #pull(start, id, reach) {
    const { studio, stage } = this;
    const hit = this.hit(start.x, start.y, reach);
    const hold = takeHold(studio.mesh, studio.clay.positions, hit.vertex);
    const spot = () => stage.toScreen(stage.toWorld(at(studio.clay.positions, hold.vertex)));
    const first = spot();
    const grip = { x: first.x - start.x, y: first.y - start.y };
    const left = (tool) => {
      const { x, y } = spot();
      return [tool.x + grip.x - x, tool.y + grip.y - y];
    };
    let moved = { x: start.x, y: start.y, at: -Infinity };
    let travelled = 0;
    studio.startStroke();
    studio.settledAt = performance.now();
    studio.sound.touch(0.55, this.#pan(start.x));
    return {
      follow: (tool, seconds) => {
        const now = performance.now();
        if (Math.hypot(tool.x - moved.x, tool.y - moved.y) > MOVED_PX) moved = { x: tool.x, y: tool.y, at: now };
        if (now - moved.at > SETTLE_MS) return;
        const [dx, dy] = left(tool);
        if (Math.hypot(dx, dy) < ARRIVED_PX) return;
        const share = 1 - Math.exp((-seconds * 1000) / (STIFF_MS + (SOFT_MS - STIFF_MS) * studio.softness));
        const world = stage.worldMovement(dx * share, dy * share, at(studio.clay.positions, hold.vertex));
        const length = this.#drag(hold, stage.toClay(world), id);
        studio.knead(length);
        studio.sound.work(length / seconds / 4, this.#pan(tool.x));
        const swing = length / world.length();
        stage.push(world.x * swing * 2.4, world.y * swing * 2.4);
        travelled += length;
      },
      end: (tool, dropped) => {
        // A quick flick lets go before the clay has caught up.
        const rest = left(tool);
        const flicked = performance.now() - moved.at < SETTLE_MS || Math.hypot(tool.x - moved.x, tool.y - moved.y) > MOVED_PX;
        if (!dropped && flicked && Math.hypot(...rest) > ARRIVED_PX)
          travelled += this.#drag(hold, stage.toClay(stage.worldMovement(...rest, at(studio.clay.positions, hold.vertex))), id);
        studio.endGesture(id);
        if (travelled > 0.12) this.onPractice?.('pull');
      },
    };
  }

  // Move the held patch in small steps and return how far the clay really went.
  #drag(hold, movement, id) {
    const { studio, stage } = this;
    const wanted = Math.hypot(...movement);
    const length = Math.min(wanted, LONGEST_STEP * MOST_STEPS);
    const steps = Math.max(1, Math.ceil(length / LONGEST_STEP));
    const part = scale(movement, length / wanted / steps);
    const before = at(studio.clay.positions, hold.vertex);
    studio.record(id);
    for (let i = 0; i < steps; i++) {
      stage.setShape(studio.clay.positions);
      studio.set({ positions: pull(studio.mesh, studio.clay.positions, stage.normals, hold, part) });
    }
    return Math.hypot(...sub(at(studio.clay.positions, hold.vertex), before));
  }

  // Turning keeps going for a moment after letting go, like a real wheel.
  #turn(start, onFriend) {
    const { stage, studio } = this;
    let { x: px, y: py } = start;
    let travelled = 0;
    const speed = { x: 0, y: 0 };
    stage.spin.set(0, 0);
    return {
      follow: (tool, seconds) => {
        const radians = stage.unitsPerPixel * 0.95;
        const yaw = (tool.x - px) * radians;
        const pitch = studio.scene === 'fired' ? 0 : (tool.y - py) * radians;
        [px, py] = [tool.x, tool.y];
        const blend = 1 - Math.exp(-seconds * 22);
        speed.x += (yaw / seconds - speed.x) * blend;
        speed.y += (pitch / seconds - speed.y) * blend;
        if (!yaw && !pitch) return;
        stage.turn(yaw, pitch);
        stage.push(-yaw * 0.7, 0);
        travelled += Math.hypot(yaw, pitch);
        studio.wake();
      },
      end: (_, dropped) => {
        if (!dropped) stage.spin.set(speed.x, speed.y).clampLength(0, 9);
        if (travelled > 0.35) {
          this.turned = true;
          this.onPractice?.('turn');
        } else if (onFriend && !dropped && performance.now() - start.at < TAP_MS) {
          studio.greet();
        }
      },
    };
  }

  #paint(start, id) {
    const { stage, studio } = this;
    let last = null;
    return {
      follow: (tool) => {
        const gap = (BRUSH_RADIUS * DAB_SPACING) / stage.unitsPerPixel;
        const distance = last ? Math.hypot(tool.x - last.x, tool.y - last.y) : Infinity;
        if (distance < gap) return;
        const from = distance < 160 ? last : { x: tool.x, y: tool.y };
        const steps = Math.min(24, Math.max(1, Math.round(distance < 160 ? distance / gap : 1)));
        const hits = [];
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const hit = this.hit(from.x + (tool.x - from.x) * t, from.y + (tool.y - from.y) * t);
          if (hit) hits.push(hit);
        }
        last = { x: tool.x, y: tool.y };
        if (!hits.length) return;
        if (studio.clay.dabs.length >= MAX_DABS) return this.#full();
        studio.record(id);
        this.#dab(hits, BRUSH_RADIUS);
        this.#maybeDrip(hits.at(-1), hits.length);
        studio.sound.work(0.22, this.#pan(tool.x));
      },
      end: () => studio.endGesture(id),
    };
  }

  #full() {
    this.studio.onNotice('This clay can’t hold any more glaze. Undo a stroke to keep painting.');
  }

  #dab(hits, radius, color = this.color(), intensity = this.intensity()) {
    const { studio } = this;
    const dabs = hits.map((hit) => makeDab(studio.mesh, studio.clay.positions, hit, { radius, color, intensity }));
    studio.set({ dabs: [...studio.clay.dabs, ...dabs] });
  }

  // Heavy glaze gathers and runs a little way down before it sets.
  #maybeDrip(hit, count) {
    this.#wet += count * BRUSH_RADIUS * DAB_SPACING * Math.random() * 2;
    if (this.#wet < DRIP_EVERY || this.intensity() < 45 || this.#drips.length > 6) return;
    this.#wet = 0;
    this.#drips.push({
      point: hit.point, vertex: hit.vertex, left: 8 + Math.random() * 14, radius: 0.05, next: 0,
      color: this.color(), intensity: Math.min(100, this.intensity() + 15),
    });
  }

  #runDrips(now) {
    const { stage, studio } = this;
    if (studio.scene !== 'glaze') this.#drips = [];
    for (const drip of this.#drips) {
      if (now < drip.next) continue;
      drip.next = now + 34 + (22 - drip.left) * 3;
      drip.left--;
      const down = stage.toClay(stage.uniforms.uUp.value.clone().set(0, -1, 0));
      const normal = at(stage.normals, drip.vertex);
      const slide = sub(down, scale(normal, dot(down, normal)));
      const next = add(drip.point, scale(slide, 0.026));
      const hit = raycast(studio.clay.positions, studio.mesh.index, add(next, scale(normal, 0.2)), scale(normal, -1));
      if (!hit || hit.distance > 0.4 || studio.clay.dabs.length >= MAX_DABS) {
        drip.left = 0;
        continue;
      }
      Object.assign(drip, { point: hit.point, vertex: hit.vertex });
      this.#dab([hit], drip.radius * (drip.left < 2 ? 1.2 : 0.9), drip.color, drip.intensity);
    }
    this.#drips = this.#drips.filter(({ left }) => left > 0);
  }

  // Carry the clay to the kiln or the toss ring, or water to the clay.
  #carry(start, isWater) {
    const { stage, studio } = this;
    const target = isWater ? studio.droplet : stage.piece;
    let { x: px, y: py } = start;
    let travelled = 0;
    studio.carried = true;
    return {
      follow: (tool) => {
        const [dx, dy] = [tool.x - px, tool.y - py];
        [px, py] = [tool.x, tool.y];
        travelled += Math.hypot(dx, dy);
        target.position.add(stage.worldMovement(dx, dy));
        if (!isWater) stage.push(dx * stage.unitsPerPixel * 1.6, -dy * stage.unitsPerPixel * 1.6);
        studio.wake();
        if (travelled < 24) return;
        if (isWater && this.hit(tool.x, tool.y, 20)) {
          this.releaseAll();
          studio.water();
        } else if (studio.scene === 'kiln' && this.#nearKiln(...this.#carriedTo(tool))) {
          this.releaseAll();
          studio.fire();
        }
      },
      end: (tool, dropped) => {
        studio.carried = false;
        if (!dropped && studio.scene === 'toss' && travelled > 28 && this.overRing(tool)) studio.toss();
      },
    };
  }

  #carriedTo({ x, y }) {
    const box = this.stage.screenBox();
    return this.#nearKiln(x, y) ? [x, y] : [box.x, box.y];
  }

  get ring() {
    const { width, height } = this.stage.view;
    const radius = Math.min(84, width * 0.15);
    return { x: width - radius - Math.min(120, width * 0.05), y: Math.max(radius + 90, height * 0.27), radius };
  }

  overRing({ x, y }) {
    const { ring } = this;
    return Math.hypot(ring.x - x, ring.y - y) < ring.radius * 1.1;
  }
}
