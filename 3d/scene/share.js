// Finding hands and drawing clay use the same graphics card. At full sharpness
// drawing starves the search: 9 looks a second instead of 30. So whenever the
// picture is moving with hands in view it is drawn with fewer pixels, and once
// more at full sharpness when it comes to rest. If the search still starves at
// the fewest pixels, every other frame is left out as well.
const PIXELS = 2.05e6;
const LATE_MS = 45;
const LATE_IN_A_ROW = 5;
const LESS = 0.7;
const LOWEST = 0.9;
const FEWEST = 0.5e6;
const WORTH_IT = 0.9;
const PATIENCE = 150;
const MOST_PATIENCE = 4800;

export class Share {
  #pixels = PIXELS;
  #late = [];
  #before = null;
  #rest = 0;
  #calm = 0;
  #patience = PATIENCE;
  #least = false;
  #pace = 1;
  #frame = 0;

  // How long the last look for hands took while the clay was being drawn.
  report(delay) {
    if (this.#rest-- > 0) return;
    if (delay <= LATE_MS) return this.#allWell();
    this.#calm = 0;
    this.#late.push(delay);
    if (this.#late.length < (delay > LATE_MS * 2 ? 3 : LATE_IN_A_ROW)) return;
    const mean = this.#late.reduce((sum, late) => sum + late) / this.#late.length;
    this.#late = [];
    if (this.#before && mean > this.#before.mean * WORTH_IT) this.#undo();
    else this.#lower(mean);
  }

  #lower(mean) {
    const before = { mean, pixels: this.#pixels, pace: this.#pace };
    if (this.#least || this.#pixels === FEWEST) {
      if (this.#pace === 2) return;
      this.#pace = 2;
    } else this.#pixels = Math.max(FEWEST, this.#pixels * LESS);
    this.#before = before;
  }

  // Drawing less made no difference: take them back and leave it for a while.
  #undo() {
    this.#pixels = this.#before.pixels;
    this.#pace = this.#before.pace;
    this.#before = null;
    this.#wait();
    this.#rest = this.#patience;
  }

  #allWell() {
    this.#late = [];
    this.#before = null;
    if ((this.#pixels === PIXELS && this.#pace === 1) || ++this.#calm < this.#patience) return;
    this.#calm = 0;
    if (this.#pace === 2) this.#pace = 1;
    else this.#pixels = Math.min(PIXELS, this.#pixels / LESS);
    this.#wait();
  }

  // Each change of mind takes twice as long as the last.
  #wait() {
    this.#patience = Math.min(MOST_PATIENCE, this.#patience * 2);
  }

  ratio(full, { width, height }) {
    const wanted = Math.sqrt(this.#pixels / (width * height));
    this.#least = wanted <= LOWEST;
    return Math.min(full, Math.max(LOWEST, wanted));
  }

  // Whether this frame should be left out.
  skip() {
    return ++this.#frame % this.#pace !== 0;
  }
}
