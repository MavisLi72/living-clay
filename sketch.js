// Living Clay — a 3D lump of clay you shape, glaze, and fire with your hands.
// p5 runs the loop and draws the flat overlay; three.js draws the clay.
import { createClayMesh } from './clay/mesh.js';
import { glazeColors, glazeCSS } from './clay/glaze.js';
import { setupGlazeShelf, setupMaterialShelf } from './finishes.js';
import { HandCamera } from './hands/camera.js';
import { DialogCursors } from './hands/dialog-cursors.js';
import { HandInput } from './hands/input.js';
import { Overlay } from './hands/overlay.js';
import { HandTracker } from './hands/tracker.js';
import { HandView, handSize } from './hands/view.js';
import { placeSpeech } from './interaction.js';
import { setupRoom } from './room.js';
import { Sound } from './audio/sound.js?v=inline-1';
import { Stage } from './scene/stage.js';
import { renderSwatches } from './scene/swatches.js';
import { Studio } from './studio.js';
import { Tools } from './tools.js';
import { Lesson } from './ui/lesson.js';

const HINT_AFTER_MS = 1200;
const NEXT_STEP_AFTER_MS = 10000;
// Hands turn faint while they work, so the clay under them can be seen.
const WORKING = new Set(['hold', 'paint', 'knead', 'press']);
const $ = (id) => document.getElementById(id);

const clayCanvas = $('clay');
const mesh = createClayMesh();
const sound = new Sound();
const stage = new Stage(clayCanvas, mesh);
const materials = setupMaterialShelf((name) => studio.chooseMaterial(name));
const glazes = setupGlazeShelf();
const studio = new Studio(stage, mesh, sound, { onChange: showControls, onNotice: notice });
const tools = new Tools(studio, glazes);
const lesson = new Lesson(studio);
const tracker = new HandTracker();
const handView = new HandView();
const dialogCursors = new DialogCursors();
const handInput = new HandInput(studio, tools);
// Feed the tracker offscreen. Camera pixels never enter the page layout.
const camera = new HandCamera(document.createElement('video'), {
  onHands: (hands, time) => {
    tracker.update(hands, time);
    if (drawing && hands.length) stage.share.report(performance.now() - time);
  },
  onState: showCamera,
});
let drawing = false;
let paused = false;
let lastActive = performance.now();
let noticeTimer;

// ——— Showing state ———
function notice(message) {
  clearTimeout(noticeTimer);
  $('toast').textContent = message;
  noticeTimer = setTimeout(() => ($('toast').textContent = ''), 6500);
}

function showControls() {
  const { scene, editable, clay } = studio;
  document.body.dataset.scene = studio.lesson ? 'lesson' : scene;
  $('undo').disabled = !editable || !studio.undoStack.length;
  $('redo').disabled = !editable || !studio.redoStack.length;
  $('new-clay').setAttribute('aria-pressed', String(scene === 'toss'));
  materials.show(clay.material);
  for (const button of $('steps').children) {
    const here = button.dataset.step === scene;
    button.toggleAttribute('aria-current', here);
    if (here) button.setAttribute('aria-current', 'step');
    button.disabled = scene === 'shape' && button.dataset.step === 'kiln';
  }
  lastActive = performance.now();
}

function showCamera(state) {
  const button = $('camera');
  button.dataset.state = state;
  button.title = state === 'on' ? 'Turn camera off' : state === 'starting' ? 'Cancel camera startup' : 'Turn camera on';
  button.setAttribute('aria-pressed', String(state === 'on'));
  if (state === 'on' || state === 'starting') return;
  handInput.clear();
  tracker.clear();
  if (!paused) lesson.withoutCamera();
  if (state === 'blocked') notice('The camera is blocked. Allow it in your browser’s site settings, or keep using the mouse.');
  if (state === 'missing') notice('No camera was found. The mouse works for everything.');
}

function fitWindow() {
  const { innerWidth: width, innerHeight: height } = window;
  const narrow = width <= 760;
  stage.resize(width, height, { side: narrow ? 18 : Math.min(190, width * 0.15), shiftY: narrow ? 66 : 22 });
  studio.wake();
}

// ——— Mouse, touch, and keys ———
const pointerId = (event) => `pointer-${event.pointerId}`;

clayCanvas.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  clayCanvas.setPointerCapture(event.pointerId);
  const reach = event.pointerType === 'touch' ? 26 : 10;
  const tool = tools.press({ id: pointerId(event), x: event.clientX, y: event.clientY, kind: event.pointerType, reach });
  clayCanvas.classList.toggle('held', Boolean(tool) && tool !== 'paint');
});
clayCanvas.addEventListener('pointermove', (event) => {
  tools.move(pointerId(event), event.clientX, event.clientY);
  if (!event.buttons && event.pointerType === 'mouse')
    clayCanvas.dataset.cursor = { pull: 'pull', greet: 'pull', paint: 'paint', carry: 'carry', fire: 'carry', water: 'carry' }[tools.preview(event.clientX, event.clientY)] || '';
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  clayCanvas.addEventListener(type, (event) => {
    tools.release(pointerId(event), { dropped: type === 'pointercancel' });
    clayCanvas.classList.remove('held');
  });
}
for (const type of ['pointerdown', 'pointermove', 'keydown'])
  window.addEventListener(type, () => (lastActive = performance.now()), { passive: true });

const TURNS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
window.addEventListener('keydown', (event) => {
  if (event.target.closest?.('input, dialog')) return;
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    if (event.shiftKey) studio.redo();
    else studio.undo();
  } else if (event.key === 'Escape') {
    if (studio.lesson) lesson.finish();
    else studio.cancelToss();
  } else if (TURNS[event.key] && !['start', 'firing'].includes(studio.scene)) {
    event.preventDefault();
    const [x, y] = TURNS[event.key];
    stage.spin.set(x * 1.9, studio.scene === 'fired' ? 0 : y * 1.9);
    tools.turned = true;
    studio.wake();
  }
});
window.addEventListener('blur', () => tools.releaseAll());
window.addEventListener('resize', fitWindow);

// ——— Buttons ———
// Mouse and touch remain available while the camera connects or is off.
function startTutorial() {
  lesson.start(camera.state === 'on' || camera.state === 'starting');
}
$('start-tutorial').onclick = () => {
  studio.go('shape');
  startTutorial();
};
$('skip-tutorial').onclick = () => studio.go('shape');
$('guide').onclick = () => (studio.lesson ? lesson.finish() : startTutorial());
$('undo').onclick = () => studio.undo();
$('redo').onclick = () => studio.redo();
$('new-clay').onclick = () => (studio.scene === 'toss' ? studio.cancelToss() : studio.startToss());
$('camera').onclick = () => (['on', 'starting'].includes(camera.state) ? camera.stop() : void camera.start());
for (const button of $('steps').children) button.onclick = () => studio.step(button.dataset.step);
for (const [id, apply] of [['music', (on) => sound.setMusic(on)], ['touch-sound', (on) => sound.setTouch(on)]]) {
  $(id).onclick = () => {
    const on = $(id).getAttribute('aria-pressed') !== 'true';
    $(id).setAttribute('aria-pressed', String(on));
    apply(on);
  };
}
tools.onPractice = (move) => lesson.practised(move);

// ——— Ghost hand ———
function guideMove(now) {
  if (tools.busy || studio.busy) return null;
  if (studio.lesson) return studio.lesson;
  if (now - studio.enteredAt < HINT_AFTER_MS) return null;
  const { scene, clay } = studio;
  if (scene === 'shape' && !studio.dry) {
    if (!clay.kneading) return camera.state === 'on' ? 'knead' : 'pull';
    return clay.kneading > 2 && !tools.turned && now - lastActive > 1500 ? 'turn' : null;
  }
  if (scene === 'glaze') return clay.dabs.length ? null : 'paint';
  return scene === 'kiln' || scene === 'toss' ? 'carry' : null;
}

function drawOverlay(overlay, hands, cursors, now) {
  const move = guideMove(now);
  const tossing = studio.scene === 'toss' && !studio.busy;
  if (!overlay.begin(!hands.length && !move && !tossing)) return;
  const calm = studio.calm.matches;
  if (tossing) overlay.ring(tools.ring, [...cursors, pointer].some((at) => at && tools.busy && tools.overRing(at)), now, calm);
  if (move) {
    const target = move === 'turn' ? stage.wheelPoint(calm ? 0 : -0.58 * Math.cos(now / 450))
      : studio.scene === 'toss' ? tools.ring : stage.toScreen(studio.kiln.mouth);
    overlay.guide(move, stage.screenBox(), now, { calm, target, byHand: camera.state === 'on', size: handSize(stage.view) });
  }
  hands.forEach(({ points }, i) => overlay.hand(points, WORKING.has(cursors[i].state) ? 0.14 : 0.36));
  const color = glazeCSS(...glazeColors[glazes.color()].slice(1));
  for (const cursor of cursors) overlay.cursor(cursor, color);
}

let pointer = null;
window.addEventListener('pointermove', (event) => (pointer = { x: event.clientX, y: event.clientY }), { passive: true });

function hintNextStep(now) {
  const next = { shape: 1, glaze: 2 }[studio.scene];
  const waiting = next && !studio.lesson && studio.clay.kneading > 0 && now - lastActive > NEXT_STEP_AFTER_MS;
  [...$('steps').children].forEach((button, i) => button.classList.toggle('ready', Boolean(waiting) && i === next));
}

// ——— The loop ———
new p5((p) => {
  let overlay;
  let before = performance.now();

  let restoreCamera = false;
  let pausedAt = 0;
  window.addEventListener('studio-pause', () => {
    paused = true;
    pausedAt = performance.now();
    restoreCamera = camera.state === 'on' || camera.state === 'starting';
    if (restoreCamera) camera.stop();
    tools.releaseAll();
    p.noLoop();
  });
  window.addEventListener('studio-resume', () => {
    paused = false;
    before = lastActive = performance.now();
    studio.settledAt += before - pausedAt;
    studio.wake();
    p.loop();
    if (restoreCamera) void camera.start();
  });

  p.setup = () => {
    p.pixelDensity(Math.min(2, window.devicePixelRatio || 1));
    p.createCanvas(window.innerWidth, window.innerHeight).parent('overlay');
    p.frameRate(240);
    overlay = new Overlay(p);
  };
  p.windowResized = () => p.resizeCanvas(window.innerWidth, window.innerHeight);

  p.draw = () => {
    const now = performance.now();
    const elapsed = now - before;
    before = now;
    const seconds = Math.min(0.05, Math.max(0.001, elapsed / 1000));

    const { videoWidth, videoHeight } = camera.video;
    const hands = handView.show(tracker.frame(now, elapsed), videoWidth / videoHeight || 4 / 3, stage.view, elapsed);
    const cursors = handInput.update(hands, now, seconds);
    if (cursors.some(({ state }) => !['open', 'ready'].includes(state))) lastActive = now;
    dialogCursors.update(document.querySelector('dialog[open]'), cursors);

    const roomOpen = $('living-room').open;
    if (roomOpen) drawing = false;
    else {
      tools.frame(seconds, now);
      const active = studio.needsFrame || tools.busy;
      studio.frame(seconds, now);
      // The last frame of a movement is drawn once more, at full sharpness.
      if (active || drawing) {
        const sharing = active && hands.length > 0 && camera.onGraphicsCard;
        if (stage.adapt(active && drawing ? elapsed : null, { sharing })) stage.render();
      }
      drawing = active;
      drawOverlay(overlay, hands, cursors, now);
      placeSpeech($('speech'), studio.scene === 'start' ? '' : studio.talk.current(now), stage.screenBox(), stage.view);
      hintNextStep(now);
    }
  };
});

// ——— Opening ———
setupRoom(studio);
fitWindow();
if (!studio.resume()) studio.go('start');
stage.frameCamera(0, true);
stage.settle(0, true);

void camera.start();
void renderSwatches(stage, materials.addSwatch).catch((error) => console.warn('Could not draw the material samples.', error));

export { camera, lesson, sound, stage, studio, tools, tracker };
