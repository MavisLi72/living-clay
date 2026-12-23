// What each material sounds like under the fingers. Real recordings carry the
// character; synthesis on top adds the crisp detail above 12 kHz that the
// recordings do not have, and makes every touch slightly different.
import { hiss, ring, tone } from './synth.js';

const GLASS = [[1, 1, 1], [2.32, 0.5, 0.7], [4.25, 0.28, 0.45], [6.63, 0.15, 0.3], [9.38, 0.08, 0.2]];
const WOOD = [[1, 1, 1], [2.57, 0.45, 0.6], [4.6, 0.2, 0.4], [7.1, 0.1, 0.25]];
const between = (low, high) => low + Math.random() * (high - low);
const choose = (list) => list[Math.floor(Math.random() * list.length)];

// `s` is how firmly the clay is being worked, 0–1.
const layers = {
  Clay: (ctx, out, time, s) => {
    hiss(ctx, out, { time, from: between(500, 800), to: between(1500, 2600), q: 2.2, gain: 0.06 + 0.09 * s, attack: 0.02, release: 0.12 });
    if (Math.random() < 0.55)
      tone(ctx, out, { time: time + between(0, 0.05), from: between(210, 320), to: between(520, 800), glide: 0.045, gain: 0.07 * s, release: 0.05 });
  },
  Bread: (ctx, out, time, s) => {
    for (let i = 0; i < 3 + s * 8; i++)
      hiss(ctx, out, { time: time + between(0, 0.13), type: 'highpass', from: between(2600, 9000), gain: between(0.04, 0.2) * (0.4 + s), attack: 0.0006, release: between(0.004, 0.014) });
  },
  Sponge: (ctx, out, time, s) => {
    hiss(ctx, out, { time, from: between(900, 1300), to: between(2600, 4200), q: 1.2, gain: 0.05 + 0.08 * s, attack: 0.035, release: 0.14 });
    hiss(ctx, out, { time, type: 'highpass', from: 7000, gain: 0.018 * s, attack: 0.03, release: 0.09 });
  },
  Glass: (ctx, out, time, s) =>
    ring(ctx, out, { time, pitch: choose([1046.5, 1174.7, 1318.5, 1568, 1760]) * between(0.995, 1.005), partials: GLASS, gain: 0.05 + 0.09 * s, release: 0.55 }),
  Wood: (ctx, out, time, s) => {
    ring(ctx, out, { time, pitch: between(170, 260), partials: WOOD, gain: 0.12 + 0.16 * s, release: 0.09 });
    hiss(ctx, out, { time, from: between(2400, 5200), q: 1.4, gain: 0.05 * s, attack: 0.001, release: 0.03 });
  },
  Water: (ctx, out, time, s) => {
    for (let i = 0; i < 1 + s * 3; i++) {
      const pitch = between(420, 1250);
      tone(ctx, out, { time: time + between(0, 0.12), from: pitch, to: pitch * between(1.3, 1.9), glide: 0.05, gain: between(0.03, 0.1) * (0.5 + s), attack: 0.004, release: 0.06 });
    }
    hiss(ctx, out, { time, from: 1400, to: 3800, q: 0.7, gain: 0.03 * s, attack: 0.03, release: 0.16 });
  },
  Cloud: (ctx, out, time, s) => {
    hiss(ctx, out, { time, from: between(500, 700), to: between(1200, 1900), q: 0.6, gain: 0.05 + 0.05 * s, attack: 0.09, release: 0.3 });
    tone(ctx, out, { time, from: choose([1568, 1760, 2093, 2349]), gain: 0.012, attack: 0.06, release: 0.5 });
  },
  Jelly: (ctx, out, time, s) => {
    const pitch = between(120, 175);
    tone(ctx, out, { time, from: pitch, to: pitch * 1.7, glide: 0.06, gain: 0.12 + 0.13 * s, attack: 0.006, release: 0.15 });
    tone(ctx, out, { time: time + 0.075, from: pitch * 1.6, to: pitch * 0.95, glide: 0.09, gain: 0.08 * s, attack: 0.01, release: 0.14 });
  },
};

const recorded = {
  Clay: 0.95, Bread: 1.3, Sponge: 1.2, Glass: 0.5, Wood: 1, Water: 0.9, Cloud: 0.45, Jelly: 0.75,
};

export function playLayer(ctx, out, material, time, strength) {
  layers[material](ctx, out, time, strength);
}

// A short window of a recording with soft edges. Overlapping windows from
// random places turn half a second of tape into an endless, unlooped texture.
export function playGrain(ctx, out, buffer, { material, time, strength, whole = false }) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  const rate = between(0.9, 1.1) * (0.96 + 0.1 * strength);
  source.playbackRate.value = rate;
  const length = whole ? buffer.duration / rate : between(0.16, 0.26);
  const latest = Math.max(0, buffer.duration - length * rate);
  const gain = ctx.createGain();
  const level = recorded[material] * (whole ? 0.75 : 0.3 + 0.55 * strength);
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(level, time + (whole ? 0.004 : length * 0.4));
  gain.gain.setValueAtTime(level, time + length * 0.6);
  gain.gain.linearRampToValueAtTime(0, time + length);
  source.connect(gain).connect(out);
  source.start(time, whole ? 0 : between(0, latest), length * rate);
}

export const effects = {
  splash: (ctx, out, time) => {
    hiss(ctx, out, { time, from: 900, to: 5200, q: 0.6, gain: 0.5, attack: 0.012, release: 0.34 });
    for (let i = 0; i < 9; i++) {
      const pitch = between(480, 1700);
      tone(ctx, out, { time: time + between(0.03, 0.42), from: pitch, to: pitch * 1.6, glide: 0.05, gain: between(0.03, 0.1), release: 0.07 });
    }
  },
  whoosh: (ctx, out, time) =>
    hiss(ctx, out, { time, from: 380, to: 2600, q: 0.9, gain: 0.75, attack: 0.16, release: 0.4 }),
  fire: (ctx, out, time, seconds) => {
    hiss(ctx, out, { time, type: 'lowpass', from: 190, q: 0.7, gain: 0.5, attack: 0.5, release: seconds });
    for (let i = 0; i < seconds * 15; i++)
      hiss(ctx, out, { time: time + between(0.1, seconds), type: 'highpass', from: between(1800, 7000), gain: between(0.02, 0.14), attack: 0.0006, release: between(0.005, 0.03) });
  },
  chime: (ctx, out, time) =>
    [523.25, 659.25, 783.99, 987.77, 1174.66].forEach((pitch, i) =>
      ring(ctx, out, { time: time + i * 0.085, pitch, partials: GLASS, gain: 0.1, release: 1.5 })),
};
