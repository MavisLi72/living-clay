// The piece being made and everything that can happen to it. `clay` is never
// edited in place: each change is a new object, so history is a list of them.
import * as THREE from 'three';
import { clamp } from './clay/geometry.js';
import { firedPalette, glazeColors, glazeCSS } from './clay/glaze.js';
import { freshClay } from './clay/mesh.js';
import { forgetClay, loadClay, saveClay } from './clay/storage.js';
import { Conversation, dryingStep } from './interaction.js';
import { Character } from './scene/character.js';
import { MATERIAL_KINDS } from './scene/clay-shader.js';
import { createDroplet } from './scene/droplet.js';
import { Kiln } from './scene/kiln.js';

const HISTORY_LIMIT = 80;
const KNEADS_TO_SOFTEN = 25;
const FIRING_MS = 3100;
const ENTER_MS = 480;
const EXIT_MS = 620;
const TOSS_MS = 650;
const rawPalette = glazeColors.map(([, ...hsl]) => glazeCSS(...hsl));
const ease = (t) => 1 - (1 - t) ** 3;

export class Studio {
  scene = 'start';
  lesson = null;
  undoStack = [];
  redoStack = [];
  #edits = new Set();
  #kneadCredit = 0;
  #shown = null;
  #moment = null;
  #awakeUntil = 0;

  constructor(stage, mesh, sound, { onChange, onNotice }) {
    Object.assign(this, { stage, mesh, sound, onChange, onNotice });
    this.calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.talk = new Conversation();
    this.kiln = new Kiln();
    this.droplet = createDroplet();
    this.character = new Character();
    stage.scene.add(this.kiln.group, this.droplet);
    stage.piece.add(this.character.group);
    this.clay = this.#freshPiece();
    this.settledAt = 0;
    this.#sync();
  }

  #freshPiece() {
    return {
      positions: freshClay(this.mesh),
      kneading: 0,
      dryness: 0,
      stage: 'shape',
      material: 'Clay',
      dabs: [],
      firedColors: null,
    };
  }

  get softness() {
    const kneaded = clamp(0.15 + this.clay.kneading / KNEADS_TO_SOFTEN * 0.85, 0.15, 1);
    return kneaded * (1 - this.clay.dryness);
  }

  get dry() {
    return this.scene === 'shape' && this.clay.dryness >= 1;
  }

  get editable() {
    return !this.lesson && ['shape', 'glaze'].includes(this.scene);
  }

  // Pick up where this browser left off. True when a fired friend was waiting.
  resume() {
    const saved = loadClay(this.mesh, MATERIAL_KINDS);
    if (saved?.stage !== 'fired') return false;
    const { turn, ...clay } = saved;
    this.clay = clay;
    this.stage.piece.quaternion.fromArray(turn);
    this.#sync();
    this.#wakeCharacter(-Infinity);
    this.go('fired');
    return true;
  }

  wake(ms = 500) {
    this.#awakeUntil = Math.max(this.#awakeUntil, performance.now() + ms);
  }

  go(scene) {
    this.releaseTools?.();
    this.scene = scene;
    this.enteredAt = performance.now();
    this.#layout();
    this.wake(1500);
    this.onChange();
  }

  set(change) {
    this.clay = { ...this.clay, ...change };
    this.wake();
  }

  // Remember the piece once per gesture, just before it first changes.
  record(gesture) {
    if (!this.editable || this.#edits.has(gesture)) return;
    this.undoStack = [...this.undoStack, this.clay].slice(-HISTORY_LIMIT);
    this.redoStack = [];
    this.#edits.add(gesture);
    this.onChange();
  }

  endGesture(gesture) {
    this.#edits.delete(gesture);
  }

  #step(from, to) {
    if (!this.editable || !this[from].length) return;
    this.releaseTools?.();
    this[to] = [...this[to], this.clay];
    this.clay = this[from].at(-1);
    this[from] = this[from].slice(0, -1);
    this.#edits.clear();
    this.settledAt = performance.now();
    this.go(this.clay.stage);
  }

  undo() {
    this.#step('undoStack', 'redoStack');
  }

  redo() {
    this.#step('redoStack', 'undoStack');
  }

  // ——— Shaping ———
  startStroke() {
    this.#kneadCredit = 0;
  }

  // One long drag counts as at most one knead. `travel` is in clay radii.
  knead(travel) {
    const credit = Math.min(1 - this.#kneadCredit, Math.abs(travel) * 4);
    this.#kneadCredit += credit;
    this.settledAt = performance.now();
    this.set({ kneading: this.clay.kneading + credit });
    if (!this.lesson) this.talk.respond(this.softness);
  }

  chooseMaterial(material) {
    if (!this.editable || this.clay.material === material) return;
    this.record('material');
    this.#edits.clear();
    this.set({ material });
    this.stage.push(0, 1.1);
    this.sound.setMaterial(material);
    this.sound.touch(0.6);
    this.onChange();
  }

  water() {
    this.record('water');
    this.#edits.clear();
    this.settledAt = performance.now();
    this.set({ dryness: 0 });
    this.stage.push(0, -1.4);
    this.sound.effect('splash');
    this.talk.say('Ah, much better!');
    this.onChange();
  }

  // ——— Steps ———
  step(name) {
    if (this.lesson || !['shape', 'glaze', 'kiln'].includes(this.scene) || name === this.scene) return;
    this.set({ stage: name === 'kiln' ? 'glaze' : name });
    this.#edits.clear();
    this.settledAt = performance.now();
    this.go(name);
  }

  #layout() {
    const { stage, scene } = this;
    const inKiln = scene === 'kiln' || scene === 'firing';
    if (!inKiln) {
      stage.home.set(0, 0, 0);
      stage.need = this.lesson || scene === 'start' || scene === 'toss' ? { halfWidth: 1.45, halfHeight: 1.62 } : null;
    } else {
      const { min, max } = stage.measure();
      const wide = max[0] - min[0];
      const total = wide + 2.75;
      stage.home.set(-total / 2 + wide / 2 - (min[0] + max[0]) / 2, 0, 0);
      stage.need = { halfWidth: total / 2 + 0.22, halfHeight: Math.max(1.85, (max[1] - min[1]) / 2 + 0.42) };
      this.kiln.group.position.set(total / 2 - 1.2, 0, -0.1);
    }
    if (scene === 'kiln') this.kiln.group.visible = true;
  }

  // The kiln takes the piece in, keeps it for three seconds, and hands it back.
  fire() {
    if (this.scene !== 'kiln') return;
    const from = this.stage.piece.position.clone();
    this.go('firing');
    this.sound.effect('fire', FIRING_MS / 1000);
    this.#moment = { kind: 'firing', at: performance.now(), from };
  }

  #finishFiring() {
    this.set({ stage: 'fired', firedColors: firedPalette(this.softness) });
    this.undoStack = this.redoStack = [];
    this.#sync();
    this.#wakeCharacter(performance.now() + EXIT_MS);
    this.sound.effect('chime');
    this.go('fired');
    this.#moment = { kind: 'leaving', at: performance.now(), from: this.kiln.mouth };
    try {
      saveClay({ ...this.clay, turn: this.stage.piece.quaternion.toArray() });
    } catch (error) {
      console.warn('Could not save the clay.', error);
      this.onNotice('This browser is out of space, so your clay was not saved. Download it to keep it.');
    }
  }

  #wakeCharacter(bornAt) {
    const { character, stage } = this;
    character.build(this.mesh, this.clay.positions, stage.normals, stage.piece.quaternion.clone());
    character.group.visible = true;
    character.bornAt = bornAt;
    stage.standing = character.legLength;
  }

  greet() {
    this.character.greet(performance.now());
    this.talk.greet();
    this.sound.touch(0.5);
  }

  // ——— Starting over ———
  startToss() {
    if (!this.editable) return;
    this.returnTo = this.scene;
    this.go('toss');
  }

  cancelToss() {
    if (this.scene === 'toss' && !this.#moment) this.go(this.returnTo);
  }

  toss() {
    this.#moment = { kind: 'toss', at: performance.now(), from: this.stage.piece.position.clone() };
    this.sound.effect('whoosh');
    this.wake(TOSS_MS + 400);
  }

  get busy() {
    return Boolean(this.#moment);
  }

  startFresh({ keepHistory = false } = {}) {
    if (keepHistory) {
      this.scene = this.returnTo;
      this.record('new');
    } else {
      this.undoStack = this.redoStack = [];
    }
    this.#edits.clear();
    this.#moment = null;
    this.clay = this.#freshPiece();
    this.character.group.visible = false;
    this.stage.standing = 0;
    this.stage.spin.set(0, 0);
    this.stage.piece.quaternion.identity();
    this.stage.piece.position.set(0, 0, 0);
    this.stage.piece.scale.setScalar(1);
    this.settledAt = performance.now();
    this.stage.piece.children.forEach((child) => child.position.set(0, 0, 0));
    this.talk.reset();
    this.go('shape');
    this.stage.push(0, -1.2);
  }

  // Set the piece aside for practice, and take it up again exactly as it was.
  putAside() {
    const { clay, undoStack, redoStack } = this;
    const turn = this.stage.piece.quaternion.clone();
    this.stage.spin.set(0, 0);
    this.set({ dryness: 0 });
    return { clay, undoStack, redoStack, turn };
  }

  takeUp({ clay, undoStack, redoStack, turn }) {
    this.startFresh();
    Object.assign(this, { undoStack, redoStack });
    this.stage.piece.quaternion.copy(turn);
    this.set(clay);
    this.onChange();
  }

  makeAnother() {
    try {
      forgetClay();
    } catch (error) {
      console.warn('Could not clear the saved clay.', error);
    }
    this.startFresh();
  }

  // ——— Each frame ———
  get needsFrame() {
    return (
      performance.now() < this.#awakeUntil || this.busy || this.stage.moving ||
      this.scene === 'start' || this.kiln.group.visible || this.character.awake || this.droplet.visible
    );
  }

  frame(seconds, now) {
    this.#playMoment(now);
    this.#dry(seconds, now);
    this.#sync();
    const { stage, kiln, character } = this;
    if (this.scene === 'start' && !this.calm.matches) stage.turn(seconds * 0.32, 0);
    this.#pose(seconds, now);
    if (kiln.group.visible) {
      kiln.group.position.y = stage.wheel.position.y - 0.42;
      if (!['kiln', 'firing'].includes(this.scene)) {
        kiln.group.position.x += seconds * (2 + (now - this.enteredAt) / 60);
        if (kiln.group.position.x > 9) kiln.group.visible = false;
      }
      kiln.animate(seconds, now, this.scene === 'firing');
    }
    this.#moveDroplet(now);
    if (character.awake) this.wake(100);
    stage.animate(seconds, now);
  }

  #pose(seconds, now) {
    const { piece, home } = this.stage;
    if (!this.busy && !this.carried) piece.position.lerp(home, 1 - Math.exp(-9 * seconds));
    if (this.#moment?.kind !== 'firing' && this.character.awake) {
      const { hop, sway } = this.character.animate(now, this.calm.matches);
      this.stage.body.parent.children.forEach((child) => {
        child.position.set(sway, hop, 0).applyQuaternion(piece.quaternion.clone().invert());
      });
    }
  }

  #playMoment(now) {
    const moment = this.#moment;
    if (!moment) return;
    const { piece } = this.stage;
    const age = now - moment.at;
    if (moment.kind === 'firing') {
      const t = Math.min(1, age / ENTER_MS);
      piece.position.lerpVectors(moment.from, this.kiln.mouth.setZ(-0.2), t);
      piece.scale.setScalar(1 - 0.72 * t);
      piece.visible = t < 1;
      if (age < FIRING_MS) return;
      piece.visible = true;
      this.#finishFiring();
    } else if (moment.kind === 'leaving') {
      const t = this.calm.matches ? 1 : ease(Math.min(1, age / EXIT_MS));
      piece.position.lerpVectors(moment.from, this.stage.home, t);
      piece.scale.setScalar(0.28 + 0.72 * t);
      if (t >= 1) this.#moment = null;
    } else {
      const t = Math.min(1, age / TOSS_MS);
      const travel = 1 - (1 - t) ** 2;
      piece.position.lerpVectors(moment.from, new THREE.Vector3(6, 3.2, -4), travel);
      piece.position.y += Math.sin(Math.PI * t) * 0.7;
      piece.scale.setScalar(Math.max(0.03, 1 - travel));
      if (!this.calm.matches) this.stage.turn(-0.09, -0.06);
      if (t >= 1) this.startFresh({ keepHistory: true });
    }
  }

  #dry(seconds, now) {
    if (this.lesson || this.scene !== 'shape' || this.clay.dryness >= 1) return;
    const dryness = dryingStep(this.clay.dryness, now - this.settledAt, seconds * 1000);
    if (dryness === this.clay.dryness) return;
    this.clay = { ...this.clay, dryness };
    this.wake(200);
    if (dryness < 1) return;
    this.releaseTools?.();
    this.talk.say('I’m dry. A little water?');
    this.onChange();
  }

  get dropletHome() {
    const { max } = this.stage.box;
    return new THREE.Vector3(Math.max(1.35, max[0] + 0.5), 0.75, 0.4);
  }

  #moveDroplet(now) {
    const { droplet } = this;
    if (droplet.visible !== this.dry) {
      droplet.visible = this.dry;
      droplet.position.copy(this.dropletHome);
    }
    if (!this.dry || this.carried) return;
    const target = this.dropletHome;
    if (!this.calm.matches) target.y += Math.sin(now / 380) * 0.07;
    droplet.position.lerp(target, 0.14);
  }

  // Bring the 3D view up to date with the piece.
  #sync() {
    const { clay, stage } = this;
    const softness = this.softness;
    if (clay !== this.#shown) {
      stage.setShape(clay.positions);
      stage.setMaterial(clay.material);
      if (clay.material !== this.#shown?.material) this.sound.setMaterial(clay.material);
      stage.glaze.sync(clay.dabs, clay.firedColors || rawPalette);
      this.#shown = clay;
    }
    const fired = clay.stage === 'fired';
    stage.uniforms.uDry.value = fired ? 0 : clay.dryness;
    stage.uniforms.uSoft.value = clamp((softness - 0.15) / 0.85, 0, 1);
    stage.uniforms.uWet.value = fired ? 0.25 : 1;
    stage.uniforms.uGloss.value = fired ? 1 : 0;
  }
}
