// Everything drawn flat over the 3D view with p5: the player's hands, the ghost
// hand that demonstrates a move, and the ring that catches a tossed clay.
import { ghostHands, hasGhost } from './ghost.js';
import { TIPS } from './pose.js';

const LOOP_MS = 2900;
const FINGERS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];
const PALM = [0, 1, 2, 5, 9, 13, 17];
const PORCELAIN = '#fbfcf7';

// 21 landmarks for a pinching hand and for a pointing one, tip-relative.
const pinching = [
  [-47, 56], [-28, 33], [-15, 21], [-4, 12], [0, 2], [-27, 0], [-11, -19], [2, -13], [0, -3], [-40, -4], [-35, -29],
  [-33, -43], [-33, -53], [-54, -2], [-55, -26], [-56, -41], [-58, -48], [-68, 3], [-73, -14], [-76, -24], [-77, -32],
];
const pointing = [
  [-29, 106], [-10, 83], [4, 76], [8, 67], [-1, 61], [-9, 50], [-3, 31], [0, 14], [0, 0], [-23, 50], [-20, 36],
  [-12, 42], [-13, 59], [-37, 52], [-34, 38], [-28, 43], [-28, 60], [-50, 57], [-48, 44], [-42, 48], [-41, 63],
];
const swing = (now, ms) => (1 - Math.cos((now / ms) * Math.PI * 2)) / 2;

export class Overlay {
  #dirty = false;
  #layer = document.createElement('canvas');

  constructor(p) {
    this.p = p;
  }

  get ctx() {
    return this.p.drawingContext;
  }

  begin(nothingToDraw) {
    if (nothingToDraw && !this.#dirty) return false;
    this.p.clear();
    this.#dirty = !nothingToDraw;
    return !nothingToDraw;
  }

  // Drawn opaque on its own layer, then laid down once, so overlapping fingers
  // keep an even translucency.
  hand(points, alpha) {
    const { width, height } = this.p;
    if (this.#layer.width !== width || this.#layer.height !== height) Object.assign(this.#layer, { width, height });
    const ctx = this.#layer.getContext('2d');
    const palm = Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y);
    const path = (ids) => {
      ctx.beginPath();
      ids.forEach((id, i) => ctx[i ? 'lineTo' : 'moveTo'](points[id].x, points[id].y));
    };
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = ctx.strokeStyle = PORCELAIN;
    ctx.lineCap = ctx.lineJoin = 'round';
    path(PALM);
    ctx.closePath();
    ctx.lineWidth = palm * 0.24;
    ctx.stroke();
    ctx.fill();
    FINGERS.forEach((finger, i) => {
      for (let joint = 0; joint < 3; joint++) {
        path([finger[joint], finger[joint + 1]]);
        ctx.lineWidth = palm * [0.24, 0.21, 0.18][joint] * (i === 4 ? 0.82 : 1);
        ctx.stroke();
      }
    });
    this.ctx.save();
    this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(this.#layer, 0, 0);
    this.ctx.restore();
  }

  cursor({ x, y, state, touches }, color) {
    if (touches) return this.#touches(touches, state !== 'ready');
    const { p } = this;
    const held = state === 'hold';
    p.strokeWeight(3);
    p.stroke(PORCELAIN);
    if (state === 'paint') p.fill(color);
    else if (held) p.fill('#bf6238');
    else p.noFill();
    p.circle(x, y, { open: 30, pinch: 20, hold: 20, paint: 22 }[state]);
    if (state !== 'open') return;
    p.stroke('#21352f59');
    p.strokeWeight(1);
    p.circle(x, y, 34);
  }

  #ghost(shape, x, y, scale = 1.15, alpha = 0.92) {
    this.hand(shape.map(([px, py]) => ({ x: x + px * scale, y: y + py * scale })), alpha);
  }

  // Show one move, over and over, right where it would happen.
  guide(move, box, now, { calm, target, byHand, size }) {
    if (byHand && move === 'turn') {
      const { x, y } = target;
      this.#ghost(pinching, x, y, 1.1);
      this.#touches([target], true);
      return;
    }
    if (byHand && hasGhost(move)) return this.#act(move, box, calm ? 0.6 : (now % LOOP_MS) / LOOP_MS, size);
    const t = calm ? 0.5 : swing(now, 1900);
    if (move === 'pull') this.#ghost(pinching, Math.max(158, box.left + 14) - t * 58, box.y - t * 12);
    if (move === 'paint') this.#ghost(pointing, box.x + (box.right - box.x) * 0.45, box.y - 34 + t * 62);
    if (move === 'turn') this.#turn(box, calm ? 0.7 : swing(now, 2600));
    if (move === 'carry') this.#carry(box, target, calm ? 0.5 : (now % 2100) / 2100);
  }

  #act(move, box, t, size) {
    const { width } = this.p;
    for (const { points, alpha, touch, touches } of ghostHands(move, t, { ...box, width }, size)) {
      this.hand(points, alpha * 0.8);
      if (touch) this.#touches(touches, true);
    }
  }

  // Where a hand meets the clay: hollow while it hovers, solid once it holds.
  #touches(points, solid) {
    const { ctx } = this;
    ctx.save();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = PORCELAIN;
    ctx.fillStyle = '#bf6238';
    for (const { x, y } of points) {
      ctx.beginPath();
      ctx.arc(x, y, solid ? 7 : 8, 0, Math.PI * 2);
      if (solid) ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  #turn(box, t) {
    const { ctx } = this;
    const half = Math.max(90, (box.right - box.left) / 2);
    const y = box.bottom + 62;
    ctx.save();
    ctx.strokeStyle = PORCELAIN;
    ctx.lineWidth = 5;
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.ellipse(box.x, box.bottom + 6, half * 1.25, 46, 0, Math.PI * 0.84, Math.PI * 0.16, true);
    ctx.stroke();
    for (const side of [-1, 1]) {
      const x = box.x + side * half * 1.25 * Math.cos(Math.PI * 0.16);
      const tip = box.bottom + 6 + 46 * Math.sin(Math.PI * 0.16);
      ctx.beginPath();
      ctx.moveTo(x - side * 17, tip - 3);
      ctx.lineTo(x, tip);
      ctx.lineTo(x - side * 3, tip + 17);
      ctx.stroke();
    }
    ctx.restore();
    this.#ghost(pinching, box.x + (t - 0.5) * half * 1.5, y);
  }

  #carry(box, target, phase) {
    const t = Math.min(1, Math.max(0, (phase - 0.15) / 0.65));
    const along = t * t * (3 - 2 * t);
    const fade = phase > 0.85 ? (1 - phase) / 0.15 : 1;
    this.#ghost(
      pinching,
      box.x + (target.x - box.x) * along,
      box.y + (target.y - box.y) * along - 34 * Math.sin(Math.PI * along),
      1.15,
      0.92 * fade,
    );
  }

  ring({ x, y, radius }, ready, now, calm) {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    if (!calm) ctx.rotate(now / 2600);
    ctx.lineCap = 'round';
    ctx.lineWidth = ready ? 9 : 6;
    ctx.strokeStyle = ready ? '#bf6238' : PORCELAIN;
    ctx.fillStyle = ready ? '#bf623840' : '#ffffff26';
    ctx.setLineDash([radius * 0.22, radius * 0.27]);
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}
