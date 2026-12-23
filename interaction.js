// The clay's side of things: it dries out if ignored, and it talks.
const DRY_AFTER_MS = 15000;
const DRYING_MS = 45000;
const CHATTER_GAP_MS = 4600;
const LINE_MS = 3600;

const lines = [
  ['Hey! Where should we start?', 'Give that edge a little pull.', 'Let’s see what happens.'],
  ['Nice, that’s a new shape.', 'Try the other side.', 'I’m getting a bit easier to shape.'],
  ['That looks pretty cool.', 'What if we make it a little wider?', 'I’m up for another try.'],
  ['You’ve got the hang of this.', 'That little curve looks good.', 'We can keep it like that.'],
  ['I like how this turned out.', 'Good work, friend.', 'Want to add one last touch?'],
];
const LEVELS = [0.3, 0.48, 0.68, 0.85];

export function dryingStep(dryness, idleMs, elapsedMs) {
  const drying = Math.min(elapsedMs, idleMs - DRY_AFTER_MS);
  return drying > 0 ? Math.min(1, dryness + drying / DRYING_MS) : dryness;
}

export function lineFor(softness, turn) {
  const level = LEVELS.filter((edge) => softness >= edge).length;
  return lines[level][turn % lines[level].length];
}

export class Conversation {
  line = '';
  #until = 0;
  #last = -Infinity;
  #turn = 0;

  say(line, ms = LINE_MS) {
    this.line = line;
    this.#until = performance.now() + ms;
  }

  respond(softness) {
    const now = performance.now();
    if (now - this.#last < CHATTER_GAP_MS) return;
    this.#last = now;
    this.say(lineFor(softness, this.#turn++));
  }

  greet() {
    this.say('Hi, friend!', 1850);
  }

  reset() {
    this.line = '';
    this.#last = -Infinity;
  }

  current(now) {
    return now < this.#until ? this.line : '';
  }
}

// Sit the bubble above the clay, always inside the window.
export function placeSpeech(bubble, line, box, view) {
  if (bubble.hidden === Boolean(line)) bubble.hidden = !line;
  if (!line) return;
  if (bubble.textContent !== line) bubble.textContent = line;
  const width = bubble.offsetWidth;
  const height = bubble.offsetHeight;
  const x = Math.min(view.width - width - 14, Math.max(14, box.x - width / 2));
  const y = Math.min(view.height - height - 110, Math.max(76, box.top - height - 26));
  const tail = Math.max(-width / 2 + 28, Math.min(width / 2 - 28, box.x - x - width / 2));
  bubble.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  bubble.style.setProperty('--tail', `${tail.toFixed(1)}px`);
}
