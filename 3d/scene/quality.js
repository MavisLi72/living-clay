// Trades a little sharpness for a steady frame rate on slower machines, and
// takes it back when it makes no difference, as on a display capped at 30 Hz.
const SLOW_MS = 18.5;
const STALL_MS = 200;
const FRAMES = 45;
const STEP = 0.82;
const LOWEST = 0.9;
const TRIES = 2;
const WORTH_IT = 0.9;
const MUCH_WORSE = 1.25;

export class Quality {
  #count = 0;
  #total = 0;
  #trial = null;
  #unhelped = 0;

  constructor(ratio) {
    this.ratio = ratio;
  }

  // Give it how long the last frame took; it answers with the ratio to draw at.
  next(elapsed) {
    if (elapsed >= STALL_MS) return this.ratio;
    this.#count++;
    this.#total += elapsed;
    if (this.#count === FRAMES) {
      const mean = this.#total / FRAMES;
      this.#count = this.#total = 0;
      this.#judge(mean);
    }
    return this.ratio;
  }

  #judge(mean) {
    const trial = this.#trial;
    if (trial && mean >= trial.mean * WORTH_IT) {
      if (trial.tries < TRIES && this.ratio > LOWEST) return this.#lower({ ...trial, tries: trial.tries + 1 });
      this.ratio = trial.ratio;
      this.#unhelped = trial.mean;
      this.#trial = null;
      return;
    }
    this.#trial = null;
    if (mean > Math.max(SLOW_MS, this.#unhelped * MUCH_WORSE) && this.ratio > LOWEST)
      this.#lower({ ratio: this.ratio, mean, tries: 1 });
  }

  #lower(trial) {
    this.#trial = trial;
    this.ratio = Math.max(LOWEST, this.ratio * STEP);
  }
}
