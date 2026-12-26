// Fired clay comes alive: a face pressed into the surface, two arms, two legs.
// Everything is a child of the clay, so the whole friend turns together.
import * as THREE from 'three';
import { clamp, normalize, raycast, sampleAt } from '../clay/geometry.js';

const INK = '#3b2820';
const front = new THREE.Vector3(0, 0, 1);
const WAVE_MS = 1450;
const DANCE_MS = 4150;

export class Character {
  constructor() {
    this.group = new THREE.Group();
    this.group.visible = false;
    const gloss = { roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08 };
    this.ink = new THREE.MeshPhysicalMaterial({ color: INK, ...gloss });
    // Drawn after see-through bodies, or glass would show a second, bent face.
    this.features = new THREE.MeshPhysicalMaterial({ color: INK, transparent: true, ...gloss });
    this.light = new THREE.MeshBasicMaterial({ color: '#fffaf0', transparent: true });
    this.blush = new THREE.MeshPhysicalMaterial({ color: '#e58474', roughness: 0.5, transparent: true, opacity: 0.85 });
    this.greetedAt = -Infinity;
    this.bornAt = -Infinity;
  }

  // `turn` is the way up the piece had when it went into the kiln.
  build(mesh, positions, normals, turn) {
    this.group.clear();
    this.group.quaternion.copy(turn).invert();
    const inverse = turn.clone().invert();
    const look = (origin, direction) => {
      const toClay = (v) => new THREE.Vector3(...v).applyQuaternion(inverse).toArray();
      const hit = raycast(positions, mesh.index, toClay(origin), toClay(direction));
      if (!hit) return null;
      const upright = (v) => new THREE.Vector3(...v).applyQuaternion(turn);
      return { point: upright(hit.point), normal: upright(normalize(sampleAt(normals, hit))) };
    };
    const face = this.#findFace(look);
    this.faceSize = face.size;
    this.faceCenter = look([face.x, face.y, 6], [0, 0, -1])?.point.toArray() ?? [face.x, face.y, 0];
    this.face = this.#buildFace(look, face);
    this.arms = [-1, 1].map((side) => this.#buildArm(look, face, side));
    this.legs = [-1, 1].map((side) => this.#buildLeg(look, face, side));
    this.group.add(this.face, ...this.arms, ...this.legs);
  }

  // The roomiest, flattest place that faces the viewer.
  #findFace(look) {
    const steps = 15;
    const span = 5;
    const spots = [];
    for (let row = 0; row < steps * 2; row++) {
      for (let col = 0; col < steps * 2; col++) {
        const x = ((col + 0.5) / steps - 1) * (span / 2);
        const y = ((row + 0.5) / steps - 1) * (span / 2);
        const hit = look([x, y, 6], [0, 0, -1]);
        spots.push({ x, y, hit });
      }
    }
    const filled = spots.filter(({ hit }) => hit);
    const empty = spots.filter(({ hit }) => !hit);
    const middle = filled.reduce((sum, { x, y }) => ({ x: sum.x + x / filled.length, y: sum.y + y / filled.length }), { x: 0, y: 0 });
    let best = { x: 0, y: 0, room: 0.2, score: -Infinity };
    for (const { x, y, hit } of filled) {
      const room = Math.min(...empty.map((spot) => Math.hypot(spot.x - x, spot.y - y)));
      const score = room + hit.normal.z * 0.35 - Math.hypot(x - middle.x, y - middle.y - 0.08) * 0.3;
      if (score > best.score) best = { x, y, room, score };
    }
    return { ...best, size: clamp(best.room / 0.72, 0.28, 1.05) };
  }

  #buildFace(look, { x, y, size }) {
    const face = new THREE.Group();
    const press = (object, dx, dy, lift = 0) => {
      const hit = look([x + dx * size, y + dy * size, 6], [0, 0, -1]);
      if (!hit) return;
      const holder = new THREE.Group();
      holder.position.copy(hit.point).addScaledVector(hit.normal, lift * size);
      holder.quaternion.setFromUnitVectors(front, hit.normal);
      holder.scale.setScalar(size);
      holder.add(object);
      face.add(holder);
    };
    const ball = (material, w, h, d) => {
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), material);
      mesh.scale.set(w, h, d);
      return mesh;
    };
    this.eyes = [-1, 1].map((side) => {
      const eye = new THREE.Group();
      const glint = ball(this.light, 0.02, 0.025, 0.012);
      glint.position.set(0.014, 0.045, 0.044);
      glint.renderOrder = 1;
      eye.add(ball(this.features, 0.064, 0.094, 0.045), glint);
      press(eye, side * 0.2, 0.09);
      press(ball(this.blush, 0.075, 0.042, 0.012), side * 0.3, -0.06);
      return eye;
    });
    const curve = [];
    for (let i = -6; i <= 6; i++) {
      const bend = (i / 6) * 1.15;
      const hit = look([x + Math.sin(bend) * 0.115 * size, y + (-0.035 - Math.cos(bend) * 0.1) * size, 6], [0, 0, -1]);
      if (hit) curve.push(hit.point.addScaledVector(hit.normal, 0.008 * size));
    }
    if (curve.length > 3) {
      const path = new THREE.CatmullRomCurve3(curve);
      face.add(new THREE.Mesh(new THREE.TubeGeometry(path, 32, 0.017 * size, 10), this.features));
      for (const end of [curve[0], curve.at(-1)]) {
        const cap = ball(this.features, 0.017 * size, 0.017 * size, 0.017 * size);
        cap.position.copy(end);
        face.add(cap);
      }
    }
    return face;
  }

  #limb(points, radius) {
    const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const limb = new THREE.Mesh(new THREE.TubeGeometry(path, 24, radius, 14), this.ink);
    limb.castShadow = true;
    return limb;
  }

  #anchor(look, face, direction, start) {
    const hit = look(start, direction);
    return hit ? hit.point.addScaledVector(new THREE.Vector3(...direction), 0.05) : new THREE.Vector3(face.x, face.y, 0);
  }

  #buildArm(look, face, side) {
    const arm = new THREE.Group();
    arm.position.copy(this.#anchor(look, face, [-side, 0, 0], [side * 6, face.y - 0.1 * face.size, 0]));
    const s = 0.6 + 0.4 * face.size;
    arm.add(this.#limb([[0, 0, 0], [side * 0.16 * s, -0.06 * s, 0.03], [side * 0.33 * s, -0.02 * s, 0.05]], 0.044 * s));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.074 * s, 24, 18), this.ink);
    hand.position.set(side * 0.35 * s, -0.01 * s, 0.05);
    hand.castShadow = true;
    arm.add(hand);
    return arm;
  }

  #buildLeg(look, face, side) {
    const leg = new THREE.Group();
    const s = 0.6 + 0.4 * face.size;
    leg.position.copy(this.#anchor(look, face, [0, 1, 0], [face.x + side * 0.24 * s, -6, 0]));
    leg.add(this.#limb([[0, 0, 0], [side * 0.03, -0.12 * s, 0], [side * 0.03, -0.25 * s, 0.01]], 0.046 * s));
    const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), this.ink);
    foot.scale.set(0.085 * s, 0.05 * s, 0.13 * s);
    foot.position.set(side * 0.045, -0.26 * s, 0.055 * s);
    foot.castShadow = true;
    leg.add(foot);
    return leg;
  }

  // How far the feet reach below the body, so the wheel can meet them.
  get legLength() {
    if (!this.legs) return 0;
    const lowest = Math.min(...this.legs.map((leg) => leg.position.y + leg.children[1].position.y - leg.children[1].scale.y));
    return -lowest;
  }

  // Where the limbs and face join, in clay space, for drawing the friend flat.
  get joints() {
    const back = this.group.quaternion;
    const place = (v) => new THREE.Vector3(...v).applyQuaternion(back).toArray();
    return {
      turn: back.clone().invert(),
      points: [...this.arms, ...this.legs].map((limb) => place(limb.position.toArray())).concat([place(this.faceCenter)]),
      faceSize: this.faceSize,
    };
  }

  greet(time) {
    this.greetedAt = time;
  }

  get awake() {
    return this.group.visible;
  }

  // Returns how far the whole body hops and sways on this frame.
  animate(time, calm) {
    const age = time - this.bornAt;
    const greeting = time - this.greetedAt;
    const waving = age < WAVE_MS || greeting < WAVE_MS;
    const wave = calm ? 0 : Math.sin((greeting < WAVE_MS ? greeting : age) / 75);
    const dancing = !calm && age >= WAVE_MS && age < DANCE_MS;
    const beat = dancing ? ((age - WAVE_MS) * Math.PI * 2) / 590 : 0;
    const strength = dancing ? Math.sin((Math.PI * (age - WAVE_MS)) / (DANCE_MS - WAVE_MS)) : 0;
    const sway = Math.sin(beat) * strength;
    const breath = calm ? 0 : Math.sin(time / 900) * 0.05;
    this.arms.forEach((arm, i) => {
      const side = i ? 1 : -1;
      const lifted = i === 1 && waving;
      const target = lifted ? 1.05 + wave * 0.38 : -0.5 - side * sway * 0.9 + breath;
      arm.rotation.z += (side * target - arm.rotation.z) * (calm ? 1 : 0.28);
    });
    this.legs.forEach((leg, i) => {
      const side = i ? 1 : -1;
      leg.rotation.x = dancing ? -Math.max(0, side * Math.sin(beat)) * 0.7 * strength : 0;
    });
    const blinking = !calm && time % 3700 > 3580;
    this.eyes.forEach((eye) => (eye.scale.y = blinking ? 0.12 : 1));
    return { hop: Math.abs(Math.sin(beat)) * strength * 0.16, sway: sway * 0.1 };
  }
}
