// The studio's slow four-chord progression, played live instead of looped: the
// same harmony and tempo every time, never the same melody, and no loop seam.
import { hiss, tone } from './synth.js';

const BEAT = 60 / 70;
const BAR = BEAT * 4;
const HORIZON = 2.5;
const LEVEL = 0.5;
const pitch = (midi) => 440 * 2 ** ((midi - 69) / 12);

// [bass, chord tones] — Cmaj9, Am9, Fmaj7, G9sus
const PROGRESSION = [
  [48, [55, 59, 62, 64]],
  [45, [55, 59, 60, 64]],
  [41, [53, 57, 60, 64]],
  [43, [53, 57, 60, 62]],
];
const MELODY = [67, 69, 71, 72, 74, 76, 79];

// A felt-muted piano note: soft hammer, warm partials that fade one by one.
function felt(ctx, out, { time, midi, level, pan }) {
  const place = ctx.createStereoPanner();
  place.pan.value = pan;
  place.connect(out);
  const base = pitch(midi);
  const life = 2.6 * 2 ** ((60 - midi) / 30);
  [[1, 1, 1], [2.001, 0.34, 0.62], [3.004, 0.15, 0.42], [4.01, 0.07, 0.3], [5.02, 0.035, 0.2]].forEach(([ratio, share, fade]) =>
    tone(ctx, place, { time, from: base * ratio, gain: level * share, attack: 0.007, release: life * fade }));
  hiss(ctx, place, { time, from: Math.min(5000, base * 5), q: 0.8, gain: level * 0.1, attack: 0.001, release: 0.025 });
}

function pad(ctx, out, { time, midi, level, pan }) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 0.4;
  filter.frequency.setValueAtTime(420, time);
  filter.frequency.linearRampToValueAtTime(1350, time + BAR * 0.55);
  filter.frequency.linearRampToValueAtTime(480, time + BAR * 1.25);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(level, time + 1.3);
  gain.gain.setValueAtTime(level, time + BAR - 0.4);
  gain.gain.linearRampToValueAtTime(0, time + BAR + 1.5);
  const place = ctx.createStereoPanner();
  place.pan.value = pan;
  filter.connect(gain).connect(place).connect(out);
  for (const cents of [-6, 5]) {
    const oscillator = ctx.createOscillator();
    oscillator.type = 'triangle';
    oscillator.frequency.value = pitch(midi);
    oscillator.detune.value = cents;
    oscillator.connect(filter);
    oscillator.start(time);
    oscillator.stop(time + BAR + 1.6);
  }
}

export function playBar(ctx, out, number, time, random = Math.random) {
  const [bass, chord] = PROGRESSION[number % PROGRESSION.length];
  const human = () => (random() - 0.5) * 0.022;
  felt(ctx, out, { time: time + 0.02 + human(), midi: bass, level: 0.1, pan: 0 });
  if (random() < 0.6)
    felt(ctx, out, { time: time + BEAT * 2.5 + human(), midi: bass + 12, level: 0.05, pan: -0.1 });
  chord.forEach((midi, i) => {
    pad(ctx, out, { time, midi, level: 0.018, pan: -0.5 + i * 0.33 });
    felt(ctx, out, { time: time + i * 0.03 + 0.03 + human(), midi, level: 0.055, pan: -0.3 + i * 0.2 });
  });
  // Rolling eighths on chord tones, with the odd rest to breathe.
  for (let step = 1; step < 8; step++) {
    if (random() < 0.42) continue;
    const midi = chord[(step * 2 + number) % chord.length] + (step % 3 === 0 ? 12 : 0);
    felt(ctx, out, { time: time + step * (BEAT / 2) + human(), midi, level: 0.034 + 0.018 * random(), pan: 0.35 - random() * 0.7 });
  }
  let note = Math.floor(random() * MELODY.length);
  for (const beat of [0.5, 1.5, 2, 3, 3.5]) {
    if (random() < 0.6) continue;
    note = Math.min(MELODY.length - 1, Math.max(0, note + Math.round((random() - 0.5) * 4)));
    felt(ctx, out, { time: time + beat * BEAT + human(), midi: MELODY[note], level: 0.07, pan: 0.18 });
  }
}

export class Music {
  #timer = null;
  #bar = 0;
  #next = 0;

  constructor(ctx, out) {
    this.ctx = ctx;
    this.gain = ctx.createGain();
    this.gain.gain.value = 0;
    this.gain.connect(out);
  }

  start() {
    const { currentTime } = this.ctx;
    this.gain.gain.cancelScheduledValues(currentTime);
    this.gain.gain.setTargetAtTime(LEVEL, currentTime, 0.5);
    if (this.#timer) return;
    this.#next = Math.max(this.#next, currentTime + 0.12);
    const schedule = () => {
      while (this.#next < this.ctx.currentTime + HORIZON) {
        playBar(this.ctx, this.gain, this.#bar++, this.#next);
        this.#next += BAR;
      }
    };
    schedule();
    this.#timer = setInterval(schedule, 500);
  }

  stop() {
    this.gain.gain.cancelScheduledValues(this.ctx.currentTime);
    this.gain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.12);
    clearInterval(this.#timer);
    this.#timer = null;
  }
}
