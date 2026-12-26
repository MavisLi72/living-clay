// The studio's sound desk: one audio context, a shared room reverb, and a
// limiter so nothing ever clips. Browsers keep it silent until a real gesture.
import { Music } from './music.js';
import { roomImpulse } from './synth.js';
import { effects, playGrain, playLayer } from './touch.js';

const GRAIN_GAP = 0.085;
const TAKES = 2;

export function createDesk(ctx) {
  const input = ctx.createGain();
  const room = ctx.createConvolver();
  room.buffer = roomImpulse(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.2;
  const limiter = ctx.createDynamicsCompressor();
  Object.entries({ threshold: -9, knee: 8, ratio: 12, attack: 0.002, release: 0.16 }).forEach(([name, value]) => {
    limiter[name].value = value;
  });
  const trim = ctx.createGain();
  trim.gain.value = 0.8;
  input.connect(limiter);
  input.connect(room).connect(wet).connect(limiter);
  limiter.connect(trim).connect(ctx.destination);
  return input;
}

export class Sound {
  #ctx = null;
  #desk = null;
  #music = null;
  #takes = new Map();
  #lastGrain = 0;
  #touchOn = true;
  #musicOn = true;
  #material = 'Clay';

  constructor() {
    const syncPlayback = () => {
      if (!this.#ctx) return;
      if (document.hidden || document.documentElement.hasAttribute('data-studio-paused')) void this.#ctx.suspend();
      else void this.#ctx.resume();
    };
    document.addEventListener('visibilitychange', syncPlayback);
    window.addEventListener('studio-pause', syncPlayback);
    window.addEventListener('studio-resume', syncPlayback);
    const unlock = () => this.#unlock();
    for (const event of ['pointerdown', 'click', 'keydown'])
      window.addEventListener(event, unlock, { capture: true, passive: true });
  }

  async #unlock() {
    if (!this.#touchOn && !this.#musicOn) return;
    if (this.#ctx?.state === 'running') return;
    try {
      if (!this.#ctx) {
        this.#ctx = new AudioContext({ latencyHint: 'interactive' });
        this.#desk = createDesk(this.#ctx);
        this.#music = new Music(this.#ctx, this.#desk);
      }
      await this.#ctx.resume();
      if (this.#ctx.state !== 'running') return;
      this.setMaterial(this.#material);
      if (this.#musicOn) this.#music.start();
    } catch (error) {
      console.warn('Could not start audio.', error);
    }
  }

  setMusic(on) {
    this.#musicOn = on;
    if (!on) this.#music?.stop();
    else if (this.#ctx?.state === 'running') this.#music.start();
    else void this.#unlock();
  }

  setTouch(on) {
    this.#touchOn = on;
    if (!on) return;
    void this.#unlock().then(() => {
      this.setMaterial(this.#material);
      this.touch(0.5);
    });
  }

  setMaterial(material) {
    this.#material = material;
    if (this.#ready) for (let take = 1; take <= TAKES; take++) void this.#load(material, take);
  }

  get #ready() {
    return this.#touchOn && this.#ctx?.state === 'running';
  }

  // Resolves to a buffer, and keeps it so later touches start instantly.
  async #load(material, take) {
    const name = `${material.toLowerCase()}-${take}`;
    if (this.#takes.has(name)) return;
    this.#takes.set(name, null);
    try {
      const response = await fetch(`sounds/${name}.wav`);
      if (!response.ok) throw new Error(`Could not load ${name}.`);
      this.#takes.set(name, await this.#ctx.decodeAudioData(await response.arrayBuffer()));
    } catch (error) {
      this.#takes.delete(name);
      console.warn(error.message);
    }
  }

  #place(pan) {
    const place = this.#ctx.createStereoPanner();
    place.pan.value = Math.max(-0.8, Math.min(0.8, pan));
    place.connect(this.#desk);
    setTimeout(() => place.disconnect(), 5000);
    return place;
  }

  #sound(strength, pan, whole) {
    const time = this.#ctx.currentTime + 0.002;
    const out = this.#place(pan);
    const take = 1 + Math.floor(Math.random() * TAKES);
    const buffer = this.#takes.get(`${this.#material.toLowerCase()}-${take}`);
    if (buffer) playGrain(this.#ctx, out, buffer, { material: this.#material, time, strength, whole });
    if (whole || Math.random() < 0.3 + 0.45 * strength)
      playLayer(this.#ctx, out, this.#material, time, strength);
  }

  // First contact.
  touch(strength = 0.6, pan = 0) {
    if (!this.#ready) return;
    this.#lastGrain = this.#ctx.currentTime;
    this.#sound(strength, pan, true);
  }

  // Called while clay is moving; louder and denser the faster it goes.
  work(speed, pan = 0) {
    if (!this.#ready) return;
    const strength = Math.min(1, speed);
    const gap = GRAIN_GAP * (1.7 - 0.7 * strength);
    if (strength < 0.03 || this.#ctx.currentTime - this.#lastGrain < gap) return;
    this.#lastGrain = this.#ctx.currentTime;
    this.#sound(strength, pan, false);
  }

  effect(name, ...details) {
    if (this.#ready) effects[name](this.#ctx, this.#place(0), this.#ctx.currentTime + 0.01, ...details);
  }
}
