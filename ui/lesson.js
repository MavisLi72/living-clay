// Practice by doing: a ghost hand shows the move, a dot fills for each try.
const STEPS = {
  knead: { title: 'Knead', tries: 3, praise: 'Mmm, right there!' },
  pull: { title: 'Pull', tries: 3, praise: 'Ooh, that’s a stretch!' },
  squeeze: { title: 'Press', tries: 2, praise: 'What a hug!' },
  turn: { title: 'Turn', tries: 2, praise: 'Wheee!' },
};
// A whole hand, or two of them, can only be seen by the camera.
const BY_HAND = ['knead', 'squeeze'];

export class Lesson {
  #steps = [];
  #done = 0;
  #before = null;
  #between = false;

  constructor(studio) {
    this.studio = studio;
    this.card = document.getElementById('lesson');
    this.title = document.getElementById('lesson-title');
    this.dots = document.getElementById('lesson-dots');
    document.getElementById('lesson-skip').onclick = () => this.finish();
  }

  get active() {
    return this.#steps.length > 0;
  }

  start(hasCamera) {
    const { studio } = this;
    this.#before = studio.putAside();
    this.#steps = Object.keys(STEPS).filter((step) => hasCamera || !BY_HAND.includes(step));
    this.#show();
    studio.go('shape');
  }

  withoutCamera() {
    if (!this.active) return;
    const [showing] = this.#steps;
    this.#steps = this.#steps.filter((step) => !BY_HAND.includes(step));
    if (this.#steps[0] !== showing) this.#show();
  }

  #show() {
    const [step] = this.#steps;
    this.#done = 0;
    this.#between = false;
    this.studio.lesson = step;
    this.card.hidden = !step;
    if (step) {
      this.title.textContent = STEPS[step].title;
      this.dots.replaceChildren(...Array.from({ length: STEPS[step].tries }, () => document.createElement('i')));
      this.#count();
    }
    // Hands may still be on the clay: the next move starts from there.
    this.studio.onChange();
  }

  #count() {
    const { children } = this.dots;
    [...children].forEach((dot, i) => dot.classList.toggle('done', i < this.#done));
    this.dots.setAttribute('aria-label', `${this.#done} of ${children.length}`);
  }

  practised(move) {
    if (this.#between || this.#steps[0] !== move) return;
    this.#done++;
    this.#count();
    if (this.#done < STEPS[move].tries) return;
    this.#between = true;
    this.studio.talk.say(STEPS[move].praise);
    this.#steps = this.#steps.slice(1);
    setTimeout(() => {
      if (!this.#between) return;
      if (this.active) this.#show();
      else this.finish();
    }, 650);
  }

  finish() {
    if (!this.studio.lesson) return;
    this.#steps = [];
    this.#between = false;
    this.studio.lesson = null;
    this.card.hidden = true;
    this.studio.takeUp(this.#before);
    this.#before = null;
    this.studio.talk.say('Your turn!');
  }
}
