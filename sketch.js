// Living Clay — free-form sculpting, two-hand palm squeeze, and a gesture guide.
// p5.js 2.x + ml5.js 1.x. No fixed radial bounds on the clay.
const N = 100;
const DETECTION_TIMEOUT = 4000;
const GRAB_DISTANCE = 55;
const SAVED_CLAY_KEY = 'living-clay.finished.v1';
const undoStack = [];
const redoStack = [];
let activeEdit = null;
let finished = false;
let clayBeforePractice = null;
let points = [],
  softness = 0.15,
  interaction = 0;
let clayX = 450,
  clayY = 264;
let handPose,
  video,
  hands = [],
  handStates = new Map(),
  cursors = [];
let cameraRequest = 0;
let cameraOn = false,
  cameraStarting = false,
  lastDetection = 0;
let palmState = null,
  palmCursors = [],
  mouseGrab = null,
  previousMouse;
let mouseMovingClay = false;
let mousePress = null;
let lastClayClick = null;
let lesson = null;
let lessonProgress = 0;
let mousePractice = {};
let squeezePractice = null;
const tutorial = {
  welcome: {
    title: 'Hi, new friend!',
    instruction:
      'Shape a little friend with your hands or mouse.',
    button: 'Start tutorial',
    next: 'pinch',
  },
  pinch: {
    title: 'Pinch and shape',
    instruction: 'Pinch my edge with your thumb and index finger, then pull.',
    button: 'Next',
    next: 'squeeze',
  },
  squeeze: {
    title: 'Try a squeeze',
    instruction:
      'Make two fists and bring them closer. Open your hands to let go.',
    button: 'Done',
    next: null,
  },
};
let fistsNeedRelease = false;
let pinchesNeedRelease = false;
const STUDIO_WIDTH = 900;
const STUDIO_HEIGHT = 620;
let studioElement;
let handLayer;
let handProjection;
let projectedFrame = null;

// The layout anchors the original artwork, but doesn't clip it. Both mouse
// and hand input undo exactly the same transform used for drawing.
function studioView() {
  const { left, top, width } = studioElement.getBoundingClientRect();
  return { left, top, zoom: width / STUDIO_WIDTH };
}

function studioPoint(x, y) {
  const { left, top, zoom } = studioView();
  return createVector((x - left) / zoom, (y - top) / zoom);
}

function screenPoint(point) {
  const { left, top, zoom } = studioView();
  return { x: left + point.x * zoom, y: top + point.y * zoom };
}

const fingers = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
];
// Fist in profile, mirrored for the opposite guide.
const fistOutline =
  'M-35 40 L-37 24 Q-52 13 -49 -3 L-47 -18 Q-47 -28 -37 -28 Q-35 -39 -24 -37 Q-18 -47 -7 -40 Q5 -43 12 -32 L18 -22 Q29 -21 31 -10 Q33 -2 24 7 L8 23 L6 40 Z';
const fistCreases =
  'M-37 -27 L-30 -14 M-24 -36 L-16 -20 M-8 -40 L1 -23 M18 -22 Q9 -22 3 -14 L-6 -3 Q-10 4 -3 8 Q2 11 12 2';
let dialogueLevel = -1;
let dialogueIndex = 0;
const messages = [
  [
    'Hey! Where should we start?',
    'Give that edge a little pull.',
    "Let's see what happens.",
  ],
  [
    "Nice, that's a new shape.",
    'Try the other side.',
    "I'm getting a bit easier to shape.",
  ],
  [
    'That looks pretty cool.',
    'What if we make it a little wider?',
    "I'm up for another try.",
  ],
  [
    "You've got the hang of this.",
    'That little curve looks good.',
    'We can keep it like that.',
  ],
  [
    'I like how this turned out.',
    'Good work, friend.',
    'Want to add one last touch?',
  ],
];
const stages = [
  'Just met',
  'Getting the hang of it',
  'Friends',
  'Good friends',
  'Studio buddies',
];

function setup() {
  studioElement = document.getElementById('studio');
  const canvas = createCanvas(innerWidth, innerHeight);
  canvas.parent('studio');
  pixelDensity(1);
  handLayer = document.createElement('canvas');
  handProjection = document.createElement('canvas');
  handProjection.id = 'hand-projection';
  handProjection.setAttribute('aria-hidden', 'true');
  handProjection.hidden = true;
  setupGlazes();
  setupTextureMenu();
  const textures = document.getElementById('textures');
  document.addEventListener('click', (event) => {
    if (!textures.contains(event.target)) textures.open = false;
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && textures.open) {
      textures.open = false;
      textures.querySelector('summary').focus();
    }
  });
  setupStudioMusic();
  setupTouchSounds();
  setupRoom();
  resetClay();
  const saved = readFinishedClay();
  if (saved && saved.restarted !== true) {
    document.body.classList.remove('welcoming');
    document.getElementById('lesson').hidden = true;
    restoreClay(saved);
    finished = true;
    setStatus('Finished and saved in this browser.');
  } else {
    showLesson('welcome');
  }
  document.getElementById('undo').onclick = () =>
    stepHistory(undoStack, redoStack);
  document.getElementById('redo').onclick = () =>
    stepHistory(redoStack, undoStack);
  document.getElementById('finish').onclick = advancePottery;
  updateStudioControls();
  document.getElementById('reset').onclick = startThrow;
  document.getElementById('throw-cancel').onclick = cancelThrow;
  document.getElementById('help').onclick = () => {
    if (lesson) {
      showLesson(null);
    } else if (!finished) {
      clayBeforePractice = claySnapshot();
      resetClay();
      showLesson('welcome');
    }
  };
  document.getElementById('lesson-next').disabled = false;
  document.getElementById('lesson-skip').disabled = false;
  document.getElementById('lesson-next').onclick = () => {
    if (lesson) showLesson(tutorial[lesson].next);
  };
  document.getElementById('lesson-skip').onclick = () => showLesson(null);

  window.addEventListener('blur', () => {
    releaseStudioInput();
  });
  for (const event of ['pointermove', 'pointerdown', 'keydown', 'click']) {
    window.addEventListener(event, notePotteryActivity, { passive: true });
  }
  let pausedAt = 0;
  let restoreCamera = false;
  window.addEventListener('studio-pause', () => {
    pausedAt = millis();
    restoreCamera = cameraOn || cameraStarting;
    releaseStudioInput();
    stopCamera();
    noLoop();
  });
  window.addEventListener('studio-resume', () => {
    const elapsed = millis() - pausedAt;
    lastMoistureFrame += elapsed;
    lastKneadAt += elapsed;
    notePotteryActivity();
    loop();
    if (restoreCamera) startCamera();
  });
  // A fast switch can happen while the initial p5 setup is still pending.
  if (document.documentElement.hasAttribute('data-studio-paused')) {
    pausedAt = millis();
    restoreCamera = true;
    noLoop();
  } else startCamera();
}
function setStatus(message) {
  const label = document.getElementById('status');
  if (label.textContent !== message) label.textContent = message;
}
function showLesson(step, praise = '') {
  const wasPracticing = Boolean(lesson);
  lesson = step;
  document.body.classList.toggle('welcoming', step === 'welcome');
  if (!step && wasPracticing) {
    if (clayBeforePractice) restoreClay(clayBeforePractice);
    else resetClay();
    clayBeforePractice = null;
    fistsNeedRelease = true;
    speakClay('Hi! Try Texture or Reset up top.');
    highlightStudioTools();
    lastClayLine = millis();
    setStatus('Pinch an edge or drag it with your mouse.');
  }
  lessonProgress = 0;
  squeezePractice = null;
  document.getElementById('lesson-progress').textContent =
    step && step !== 'welcome' ? '0 / 3' : '';
  const overlay = document.getElementById('lesson');
  overlay.hidden = !step;
  overlay.classList.toggle('lesson-welcome', step === 'welcome');
  updateStudioControls();
  if (!step) return;
  const card = tutorial[step];
  document.getElementById('lesson-title').textContent = praise + card.title;
  document.getElementById('lesson-instruction').textContent = card.instruction;
  document.getElementById('lesson-next').textContent = card.button;
  document.getElementById('lesson-skip').hidden = step !== 'welcome';
}
function practiceLesson(action, movement, stroke) {
  if (lesson === action)
    stroke.practiceTravel = (stroke.practiceTravel || 0) + movement;
}
function finishPractice(action, stroke) {
  if (
    lesson !== action ||
    (stroke?.practiceTravel || 0) < (action === 'pinch' ? 18 : 24)
  )
    return false;
  stroke.practiceTravel = 0;
  lessonProgress++;
  document.getElementById('lesson-progress').textContent =
    `${lessonProgress} / 3`;
  if (lessonProgress < 3) return false;
  showLesson(tutorial[lesson].next, action === 'pinch' ? 'Great! ' : '');
  return true;
}
function resetClay() {
  resetPottery();
  points = Array.from({ length: N }, (_, i) => {
    let a = (TWO_PI * i) / N,
      r = 110 + 5 * sin(3 * a) + 3 * cos(5 * a);
    return createVector(r * cos(a), r * sin(a));
  });
  clayX = STUDIO_WIDTH / 2;
  clayY = 264;
  softness = 0.15;
  interaction = 0;
  clearMoisture();
  speech = null;
  lastClayLine = -Infinity;
  releaseStudioInput();
  fistsNeedRelease = false;
  pinchesNeedRelease = false;
  lessonProgress = 0;
  dialogueLevel = -1;
  updateDialogue();
}
function releaseStudioInput() {
  waterDrag = null;
  mouseGrab = null;
  mouseMovingClay = false;
  mousePress = null;
  lastClayClick = null;
  activeEdit = null;
  clearTracking();
}
function claySnapshot() {
  return {
    x: clayX,
    y: clayY,
    interaction,
    moistureLoss,
    potteryStage,
    glazeStrokes: glazeStrokes.slice(),
    firedColors,
    surfaceTexture,
    points: points.map(({ x, y }) => [x, y]),
  };
}
function restoreClay(snapshot) {
  releaseStudioInput();
  clayX = snapshot.x;
  clayY = snapshot.y;
  interaction = snapshot.interaction;
  shapeHint = interaction === 0;
  potteryStage = snapshot.potteryStage || 'shape';
  glazeStrokes = snapshot.glazeStrokes?.slice() || [];
  firedColors = snapshot.firedColors || null;
  surfaceTexture = textureNames.includes(snapshot.surfaceTexture)
    ? snapshot.surfaceTexture
    : 'Clay';
  points = snapshot.points.map(([x, y]) => createVector(x, y));
  clearMoisture(
    Number.isFinite(snapshot.moistureLoss)
      ? constrain(snapshot.moistureLoss, 0, 1)
      : 0,
  );
  fistsNeedRelease = true;
  pinchesNeedRelease = false;
  dialogueLevel = -1;
  updateDialogue();
}
function recordEdit(input) {
  if (lesson || finished || activeEdit === input) return;
  undoStack.push(claySnapshot());
  if (undoStack.length > 100) undoStack.shift();
  redoStack.length = 0;
  activeEdit = input;
  updateStudioControls();
}
function stepHistory(from, to) {
  if (!canUseHistory() || !from.length) return;
  to.push(claySnapshot());
  restoreClay(from.pop());
  updateStudioControls();
}
function updateStudioControls() {
  document.getElementById('undo').disabled =
    !canUseHistory() || !undoStack.length;
  document.getElementById('redo').disabled =
    !canUseHistory() || !redoStack.length;
  updatePotteryControls();
  updateRoomControls();
  document.getElementById('studio-controls').hidden = finished;
  document.getElementById('throw-guide').hidden =
    !throwState || Boolean(throwState.flight);
  document
    .getElementById('studio')
    .classList.toggle('is-learning', Boolean(lesson));
}
function readFinishedClay() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_CLAY_KEY));
    if (
      saved &&
      [saved.x, saved.y, saved.interaction].every(Number.isFinite) &&
      saved.interaction >= 0 &&
      Array.isArray(saved.points) &&
      saved.points.length === N &&
      saved.points.every(
        (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite),
      )
    ) {
      return saved;
    }
  } catch (error) {
    console.warn('Could not read the saved clay.', error);
  }
  return null;
}
function finishClay() {
  if (finished || lesson) return;
  try {
    localStorage.setItem(SAVED_CLAY_KEY, JSON.stringify(claySnapshot()));
  } catch (error) {
    setStatus('Could not save in this browser. You can try saving again.');
    return;
  }
  finished = true;
  releaseStudioInput();
  updateStudioControls();
  setStatus('Finished and saved in this browser.');
}
function restartClay() {
  // Keep the last finished piece until the player finishes this new one.
  try {
    localStorage.setItem(
      SAVED_CLAY_KEY,
      JSON.stringify({ ...claySnapshot(), restarted: true }),
    );
  } catch (error) {
    setStatus('This browser could not start a new piece.');
    return;
  }
  finished = false;
  undoStack.length = 0;
  redoStack.length = 0;
  resetClay();
  updateStudioControls();
  setStatus('New clay. Pinch an edge or drag it with your mouse.');
  startCamera();
}
function clearTracking() {
  if (handProjection) handProjection.hidden = true;
  projectedFrame = null;
  if (waterDrag?.source === 'hand') waterDrag = null;
  squeezePractice = null;
  if (throwState?.grab?.source === 'hand') dropTossGrab();
  releasePotteryInput();
  hands = [];
  clearHandControls();
  handStates.clear();
  cursors = [];
  palmState = null;
  palmCursors = [];
  if (activeEdit === 'pinch' || activeEdit === 'fists') activeEdit = null;
}
async function startCamera() {
  if (cameraStarting || cameraOn) return;
  const request = ++cameraRequest;
  cameraStarting = true;
  setStatus('Connecting camera…');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 } },
      audio: false,
    });
    if (request !== cameraRequest) {
      stream.getTracks().forEach((track) => track.stop());
      return;
    }
    // HandPose receives the same p5.MediaElement it uses for hand tracking.
    video = createVideo([]);
    const element = video.elt;
    element.muted = true;
    element.playsInline = true;
    element.srcObject = stream;
    video.size(640, 480);
    video.hide();
    await Promise.all([element.play(), waitForCameraFrame(element)]);
    if (request !== cameraRequest) return;
    if (!handPose)
      handPose = await ml5.handPose({
        maxHands: 2,
        flipped: false,
        modelType: 'lite',
      });
    if (request !== cameraRequest) return;
    cameraOn = true;
    lastDetection = millis();
    handPose.detectStart(video, gotHands);
    if (!finished && potteryStage === 'shape') setStatus('Camera ready. Show your hand.');
  } catch (error) {
    if (request !== cameraRequest) return;
    console.warn('Could not start the camera.', error);
    stopCamera();
    if (potteryStage !== 'firing')
      setStatus('Camera unavailable. You can still sculpt with your mouse.');
  } finally {
    if (request === cameraRequest) cameraStarting = false;
  }
}
function waitForCameraFrame(element) {
  if (element.readyState >= 2) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      element.removeEventListener('loadeddata', onFrame);
      reject(new Error('No camera frames arrived.'));
    }, 20000);
    function onFrame() {
      window.clearTimeout(timeout);
      resolve();
    }
    element.addEventListener('loadeddata', onFrame, { once: true });
  });
}
function stopCamera() {
  cameraRequest++;
  cameraStarting = false;
  cameraOn = false;
  try {
    if (handPose) handPose.detectStop();
  } catch (e) {
    console.warn(e);
  }
  if (video) {
    video.elt.srcObject?.getTracks().forEach((track) => track.stop());
    video.remove();
    video = null;
  }
  clearTracking();
}
let potteryIdleSince = 0;
let lastIdleHandPoints = [];

function notePotteryActivity() {
  potteryIdleSince = millis();
  document.getElementById('finish').classList.remove('idle-hint');
}

function updatePotteryIdle() {
  const button = document.getElementById('finish');
  const ready = !button.disabled && !button.hidden && !finished &&
    !lesson && !throwState && !document.hidden &&
    !document.getElementById('living-room').open &&
    (potteryStage === 'shape' || potteryStage === 'glaze');
  if (!ready) {
    notePotteryActivity();
    return;
  }
  button.classList.toggle('idle-hint', millis() - potteryIdleSince >= 10000);
}

function draw() {
  updatePotteryIdle();
  if (width !== innerWidth || height !== innerHeight)
    resizeCanvas(innerWidth, innerHeight, true);
  clear();
  if (
    cameraOn &&
    millis() - lastDetection > DETECTION_TIMEOUT &&
    hands.length
  ) {
    clearTracking();
    if (!finished && !document.querySelector('dialog[open]'))
      setStatus('Show your hands to the camera.');
  }
  if (lesson === 'welcome') {
    handProjection.hidden = true;
    return;
  }
  const view = studioView();
  push();
  translate(view.left, view.top);
  scale(view.zoom);
  updateFiring();
  updateToss();
  updateMoisture();
  if (!finished) updateDialogue();
  const emerging = kilnExitAt && millis() - kilnExitAt < 500;
  if (potteryStage === 'kiln' || potteryStage === 'firing' || emerging)
    drawKiln();
  if (throwState?.flight) {
    drawTossFlight();
  } else if (potteryStage === 'firing') {
    drawClayEnteringKiln();
  } else if (emerging && !calmMotion.matches) {
    drawClayLeavingKiln();
  } else if (potteryStage === 'fired') {
    drawFiredCharacter();
  } else {
    drawShadow();
    drawClay();
  }
  if (throwState) drawTossGuide();
  else if (lesson) drawGuide();
  else drawGestureHint();
  drawPotteryPointer();
  drawInterface();
  if (clayIsDry() && !throwState) drawWaterDrop();
  drawSpeechBubble();
  pop();
  drawTrackedHands();
}
function bounds(shape = points) {
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity;
  for (let p of shape) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return {
    minX,
    maxX,
    minY,
    maxY,
    w: maxX - minX,
    h: maxY - minY,
    cx: (minX + maxX) / 2,
    cy: (minY + maxY) / 2,
  };
}
function traceClay(ctx, shape = points) {
  let a = shape[shape.length - 1],
    b = shape[0];
  ctx.beginPath();
  ctx.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2);
  for (let i = 0; i < shape.length; i++) {
    let p = shape[i],
      n = shape[(i + 1) % shape.length];
    ctx.quadraticCurveTo(p.x, p.y, (p.x + n.x) / 2, (p.y + n.y) / 2);
  }
  ctx.closePath();
}
function drawClay() {
  push();
  translate(clayX, clayY);
  renderClayBody(drawingContext);
  pop();
}
function renderClayBody(ctx) {
  let b = bounds(),
    g = ctx.createRadialGradient(
      b.cx - b.w * 0.23,
      b.cy - b.h * 0.27,
      1,
      b.cx,
      b.cy,
      max(b.w, b.h, 5) * 0.85,
    );
  let t = constrain((softness - 0.15) / 0.85, 0, 1);
  g.addColorStop(
    0,
    lerpColor(color('#cbbba8'), color('#f1d3b7'), t).toString(),
  );
  g.addColorStop(
    0.47,
    lerpColor(color('#ad9984'), color('#c99e7b'), t).toString(),
  );
  g.addColorStop(
    1,
    lerpColor(color('#786758'), color('#97674e'), t).toString(),
  );
  ctx.fillStyle = g;
  traceClay(ctx);
  ctx.fill();
  const reference = surfaceTexture === 'Cloud' || surfaceTexture === 'Water';
  if (reference) drawReferenceSurface(ctx, b, surfaceTexture);
  else if (surfaceTexture !== 'Clay') drawClayTexture(ctx, b, surfaceTexture);
  if (glazeStrokes.length) {
    traceClay(ctx);
    drawGlazes(ctx);
  }
  if (moistureLoss && potteryStage === 'shape') {
    traceClay(ctx);
    drawDryClay(ctx, b);
  }
}
function drawShadow() {
  const { cx, cy, w, maxY } = bounds();
  const ctx = drawingContext;
  ctx.save();
  ctx.translate(clayX + cx + w * 0.06, clayY + maxY + 9);
  ctx.filter = 'blur(8px)';
  ctx.scale(1.06, 0.1);
  ctx.translate(-cx, -cy);
  ctx.fillStyle = 'rgba(82, 58, 40, .25)';
  traceClay(ctx);
  ctx.fill();
  ctx.restore();
}
function findGrab(x, y, reach = GRAB_DISTANCE) {
  let best = null,
    d = reach;
  for (let i = 0; i < points.length; i++) {
    let q = points[i],
      v = dist(x - clayX, y - clayY, q.x, q.y);
    if (v < d) {
      d = v;
      best = i;
    }
  }
  return best;
}
// Geometry protection: detect non-adjacent polygon intersections.
function orientation(a, b, c) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function intersects(a, b, c, d) {
  let e = 1e-7;
  if (
    Math.max(a.x, b.x) + e < Math.min(c.x, d.x) ||
    Math.max(c.x, d.x) + e < Math.min(a.x, b.x) ||
    Math.max(a.y, b.y) + e < Math.min(c.y, d.y) ||
    Math.max(c.y, d.y) + e < Math.min(a.y, b.y)
  )
    return false;
  let u = orientation(a, b, c),
    v = orientation(a, b, d),
    w = orientation(c, d, a),
    z = orientation(c, d, b);
  return (
    ((u <= e && v >= -e) || (v <= e && u >= -e)) &&
    ((w <= e && z >= -e) || (z <= e && w >= -e))
  );
}
function selfIntersects(s) {
  let n = s.length;
  for (let i = 0; i < n; i++) {
    let a = s[i],
      b = s[(i + 1) % n];
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-5) return true;
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (intersects(a, b, s[j], s[(j + 1) % n])) return true;
    }
  }
  return false;
}
function sampleOutline(s) {
  let result = [];
  for (let i = 0; i < s.length; i++) {
    let p = s[i],
      a = s[(i + s.length - 1) % s.length],
      b = s[(i + 1) % s.length],
      sx = (a.x + p.x) / 2,
      sy = (a.y + p.y) / 2,
      ex = (p.x + b.x) / 2,
      ey = (p.y + b.y) / 2;
    for (let j = 0; j < 3; j++) {
      let t = j / 3,
        u = 1 - t;
      result.push({
        x: u * u * sx + 2 * u * t * p.x + t * t * ex,
        y: u * u * sy + 2 * u * t * p.y + t * t * ey,
      });
    }
  }
  return result;
}
function deformClay(index, dx, dy, input) {
  if (finished || clayIsDry() || index === null || !points[index]) return false;
  let m = Math.hypot(dx, dy);
  if (m < 0.15) return false;
  if (m > 18) {
    dx *= 18 / m;
    dy *= 18 / m;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const pressure =
      input === 'pinch'
        ? Math.max(softness, 0.24 * (1 - moistureLoss))
        : softness;
    let f = pressure * Math.pow(0.5, attempt);
    const s = points.map((p, i) => {
      let k = Math.abs(i - index);
      k = Math.min(k, points.length - k);
      let a = Math.exp((-k * k) / (2 * 3.6 * 3.6)) * f;
      return createVector(p.x + dx * a, p.y + dy * a);
    });
    // Blend neighboring points near the grab for the softer feel of the original brush.
    const rounded = s.map((point, i) => {
      const left = s[(i + s.length - 1) % s.length];
      const right = s[(i + 1) % s.length];
      const offset = Math.abs(i - index);
      const distance = Math.min(offset, s.length - offset);
      const blend = 0.12 * Math.exp(-(distance ** 2) / (2 * 4.5 ** 2));
      return createVector(
        lerp(point.x, (left.x + right.x) / 2, blend),
        lerp(point.y, (left.y + right.y) / 2, blend),
      );
    });
    if (!selfIntersects(rounded) && !selfIntersects(sampleOutline(rounded))) {
      recordEdit(input);
      points = rounded;
      shapeHint = false;
      return true;
    }
  }
  return false;
}
function squeezeClay(logChange) {
  if (finished || clayIsDry() || Math.abs(logChange) < 0.001) return false;
  let b = bounds(),
    s = Math.exp(
      constrain(logChange, -0.12, 0.12) * lerp(0.55, 1.15, softness),
    );
  if (!Number.isFinite(s) || s <= 0) return false;
  recordEdit('fists');
  shapeHint = false;
  points = points.map((p) =>
    createVector(b.cx + (p.x - b.cx) * s, b.cy + (p.y - b.cy) / s),
  );
  return true;
}
function growClay(m) {
  // A long, continuous drag contributes at most one knead.
  const credit = Math.min(1 - kneadCredit, Math.abs(m) / 28);
  kneadCredit += credit;
  interaction += credit * ((1 - 0.15) / (0.00065 * 25));
  lastKneadAt = millis();
  updateSoftness();
  respondToKnead();
  playTouchSound();
}
function updateDialogue() {
  let level =
    softness < 0.3
      ? 0
      : softness < 0.48
        ? 1
        : softness < 0.68
          ? 2
          : softness < 0.85
            ? 3
            : 4;
  if (level !== dialogueLevel) {
    dialogueLevel = level;
    dialogueIndex = 0;
  }
}
// Mirror the camera once into viewport pixels.
function handScreenPosition(point) {
  const vw = video?.elt.videoWidth || 640;
  const vh = video?.elt.videoHeight || 480;
  return {
    x: (1 - point.x / vw) * window.innerWidth,
    y: point.y / vh * window.innerHeight,
  };
}

function mapFinger(p) {
  const screen = handScreenPosition(p);
  return studioPoint(screen.x, screen.y);
}

let handControlPointer;
let pointingHand = null;
let handControlArmed = false;
let handControlPressed = false;
let edgeScrollSince = 0;

function clearHandControls() {
  pointingHand = null;
  handControlArmed = false;
  handControlPressed = false;
  edgeScrollSince = 0;
  if (handControlPointer) handControlPointer.hidden = true;
}

function pointAtControl(position) {
  const element = document.elementFromPoint(position.x, position.y);
  const target = element?.closest(
    'button, summary, input[type="text"]',
  );
  return target?.matches(':disabled, [aria-disabled="true"]') ? null : target;
}

function trackHandControls() {
  const hand = hands.find(item => item.handedness === pointingHand) || hands[0];
  if (!hand) {
    clearHandControls();
    return false;
  }
  if (hand.handedness !== pointingHand) {
    clearHandControls();
    pointingHand = hand.handedness;
  }

  const tip = handScreenPosition(hand.keypoints[8]);
  const thumb = handScreenPosition(hand.keypoints[4]);
  const ratio = pinchRatio(hand);
  if (ratio >= 0.46) {
    handControlArmed = true;
    handControlPressed = false;
  }
  const pinched = ratio < 0.34;
  const aim = pinched ? { x: (tip.x + thumb.x) / 2, y: (tip.y + thumb.y) / 2 } : tip;
  const target = pointAtControl(aim) || pointAtControl(tip);
  const modal = document.querySelector('dialog[open]');

  if (!handControlPointer) {
    handControlPointer = document.createElement('span');
    handControlPointer.id = 'hand-control-pointer';
    handControlPointer.setAttribute('aria-hidden', 'true');
  }
  const surface = modal || document.body;
  if (handControlPointer.parentElement !== surface) surface.append(handControlPointer);
  handControlPointer.hidden = lesson !== 'welcome' && !target && !modal && !finished;
  handControlPointer.style.left = aim.x + 'px';
  handControlPointer.style.top = aim.y + 'px';
  handControlPointer.classList.toggle('over-control', Boolean(target));

  const scrollDirection = aim.y < 25 ? -1 :
    aim.y > window.innerHeight - 25 ? 1 : 0;
  if (scrollDirection && !modal && !target && ratio >= 0.46) {
    edgeScrollSince ||= millis();
    if (millis() - edgeScrollSince > 350) window.scrollBy(0, scrollDirection * 12);
  } else {
    edgeScrollSince = 0;
  }

  if (handControlPressed) return true;
  if (!pinched || !handControlArmed) return false;
  handControlArmed = false;
  if (!target) return false;

  releaseStudioInput();
  pointingHand = hand.handedness;
  handControlPressed = true;
  if (target.matches('input[type="text"]')) target.focus();
  else target.click();
  // Button handlers can reset tracking while changing scenes.
  pointingHand = hand.handedness;
  handControlPressed = true;
  return true;
}

function palmCenter(h) {
  let k = h.keypoints,
    ids = [0, 5, 9, 13, 17];
  return mapFinger({
    x: ids.reduce((s, i) => s + k[i].x, 0) / 5,
    y: ids.reduce((s, i) => s + k[i].y, 0) / 5,
  });
}
function jointAngle(a, b, c) {
  let x = a.x - b.x,
    y = a.y - b.y,
    z = (a.z || 0) - (b.z || 0),
    u = c.x - b.x,
    v = c.y - b.y,
    w = (c.z || 0) - (b.z || 0);
  let m = Math.hypot(x, y, z) * Math.hypot(u, v, w);
  return m < 1e-8
    ? 180
    : (Math.acos(constrain((x * u + y * v + z * w) / m, -1, 1)) * 180) /
        Math.PI;
}
function isFist(hand) {
  return [hand.keypoints3D, hand.keypoints].some((keypoints) => {
    if (!keypoints || keypoints.length < 21) return false;
    let curled = 0;
    for (const base of [5, 9, 13, 17]) {
      const knuckle = jointAngle(
        keypoints[base],
        keypoints[base + 1],
        keypoints[base + 2],
      );
      const finger = jointAngle(
        keypoints[base + 1],
        keypoints[base + 2],
        keypoints[base + 3],
      );
      if (knuckle < 125 || (knuckle < 150 && finger < 130)) curled++;
    }
    return curled >= 3;
  });
}
function pinchRatio(h) {
  let k = h.keypoints;
  return (
    Math.hypot(k[4].x - k[8].x, k[4].y - k[8].y) /
    Math.max(1, Math.hypot(k[0].x - k[9].x, k[0].y - k[9].y))
  );
}
function validHand(h) {
  return (
    h?.keypoints?.length >= 21 &&
    h.keypoints
      .slice(0, 21)
      .every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
  );
}
function gotHands(results, error) {
  if (!cameraOn || document.hidden) return;
  if (error) {
    clearTracking();
    setStatus('Hand tracking interrupted.');
    return;
  }
  hands = (results || []).filter(validHand).slice(0, 2);
  lastDetection = millis();
  const fingertips = hands.flatMap(hand =>
    [4, 8].map(index => mapFinger(hand.keypoints[index])),
  );
  if (fingertips.length !== lastIdleHandPoints.length ||
      fingertips.some((point, i) => point.dist(lastIdleHandPoints[i]) >= 8)) {
    lastIdleHandPoints = fingertips;
    if (hands.length) notePotteryActivity();
  }
  if (trackHandControls() || finished || document.querySelector('dialog[open]')) return;
  if (throwState) {
    trackTossHands();
    return;
  }
  if (clayIsDry()) {
    trackWaterHands();
    return;
  }
  if (potteryStage !== 'shape') {
    potteryHands();
    return;
  }
  if (lesson === 'welcome' || mouseGrab !== null || mouseMovingClay) {
    handStates.clear();
    palmState = null;
    palmCursors = [];
    cursors = [];
    return;
  }
  const closedFists = new Set(hands.filter(isFist));
  if (hands.length !== 2) squeezePractice = null;
  const fistsOpen =
    hands.length === 2 &&
    closedFists.size === 0 &&
    hands.every((h) => pinchRatio(h) >= 0.55);
  if (fistsOpen && squeezePractice) {
    const stroke = squeezePractice;
    squeezePractice = null;
    if (finishPractice('squeeze', stroke)) return;
  }
  if (fistsOpen) {
    fistsNeedRelease = false;
  }
  if (processPalms(closedFists.size === 2)) {
    handStates.clear();
    cursors = [];
    setStatus(
      palmState.started
        ? 'Squeezing · open your hands to let go.'
        : 'Bring your fists closer.',
    );
  } else {
    if (activeEdit === 'fists') activeEdit = null;
    if (
      pinchesNeedRelease &&
      hands.length &&
      hands.some((h) => !closedFists.has(h) && pinchRatio(h) >= 0.42)
    ) {
      pinchesNeedRelease = false;
    }
    if (pinchesNeedRelease) {
      cursors = [];
      handStates.clear();
    } else {
      processPinches(closedFists.size === 2 ? closedFists : new Set());
    }
    if (!hands.length) {
      setStatus('Show your hand to the camera.');
    } else if (hands.length === 2 && fistsNeedRelease) {
      setStatus('Open both hands to squeeze again.');
    } else if (cursors.some((cursor) => cursor.grab !== null)) {
      setStatus('Pinch and pull.');
    } else if (cursors.some((cursor) => cursor.pinching)) {
      setStatus('Move the ring to the clay edge.');
    } else {
      setStatus('Pinch the clay edge to shape it.');
    }
  }
}
function processPalms(bothFistsClosed) {
  palmCursors = [];
  if (!bothFistsClosed || (!palmState && fistsNeedRelease)) {
    palmState = null;
    return false;
  }
  let pair = hands
      .map((h) => ({ h, p: palmCenter(h) }))
      .sort((a, b) => a.p.x - b.p.x),
    a = pair[0].p,
    b = pair[1].p;
  const box = bounds();
  const cx = clayX + box.cx;
  const cy = clayY + box.cy;
  const distance = Math.max(25, b.x - a.x);
  if (!palmState) {
    const nearClay =
      b.x - a.x >= 25 &&
      a.x <= cx + 50 &&
      b.x >= cx - 50 &&
      Math.abs(a.y - cy) <= box.h / 2 + 100 &&
      Math.abs(b.y - cy) <= box.h / 2 + 100 &&
      Math.abs(a.x - (clayX + box.minX)) <= 195 &&
      Math.abs(b.x - (clayX + box.maxX)) <= 195;
    if (!nearClay) return false;
    kneadCredit = 0;
    palmState = {
      raw: distance,
      filtered: distance,
      applied: distance,
      started: false,
      closest: distance,
    };
    if (lesson === 'squeeze') squeezePractice = palmState;
    fistsNeedRelease = true;
    pinchesNeedRelease = true;
  }

  palmCursors = [a, b];
  const stroke = palmState;
  if (Math.abs(distance - stroke.raw) > 125) {
    // A tracking jump sets a new reference without deforming the clay.
    stroke.raw = distance;
    stroke.filtered = distance;
    stroke.applied = distance;
    stroke.closest = distance;
    return true;
  }

  const movement = distance - stroke.raw;
  stroke.raw = distance;
  stroke.filtered = lerp(stroke.filtered, distance, 0.4);

  if (!stroke.started) {
    stroke.applied = Math.max(stroke.applied, distance);
    if (stroke.applied - stroke.filtered < 8 || stroke.applied - distance < 8)
      return true;
    stroke.started = true;
    stroke.closest = distance;
  }
  stroke.closest = Math.min(stroke.closest, distance);
  if (distance - stroke.closest > 12) {
    palmState = null;
    palmCursors = [];
    return false;
  }

  const change = stroke.applied - stroke.filtered;
  if (
    movement <= 0 &&
    distance < stroke.applied &&
    change > 1.5 &&
    squeezeClay(Math.log(stroke.filtered / stroke.applied))
  ) {
    stroke.applied = stroke.filtered;
    growClay(change);
    practiceLesson('squeeze', change, stroke);
  }
  return Boolean(palmState);
}
function processPinches(closedFists) {
  cursors = [];
  let seen = new Set();
  for (let i = 0; i < hands.length; i++) {
    let h = hands[i],
      id = h.handedness || String(i);
    if (closedFists.has(h)) continue;
    if (seen.has(id)) id += '_' + i;
    seen.add(id);
    let a = mapFinger(h.keypoints[4]),
      b = mapFinger(h.keypoints[8]),
      p = createVector((a.x + b.x) / 2, (a.y + b.y) / 2),
      ratio = pinchRatio(h);
    if (!handStates.has(id))
      handStates.set(id, {
        pos: p.copy(),
        raw: p.copy(),
        pinching: false,
        grab: null,
        mustOpen: true,
      });
    let s = handStates.get(id);
    const travel = p5.Vector.dist(p, s.raw);
    if (travel > 100) {
      s.pos = p.copy();
      s.raw = p.copy();
      s.grab = null;
      s.pinching = false;
      s.mustOpen = true;
      s.practiceTravel = 0;
      continue;
    }
    s.raw = p.copy();
    let old = s.pos.copy();
    // Steady the cursor at rest and let it catch up during deliberate movement.
    const follow = lerp(0.32, 0.72, constrain((travel - 2) / 18, 0, 1));
    s.pos.lerp(p, follow);
    let pinching = ratio < (s.pinching ? 0.48 : 0.34);
    if (s.mustOpen) {
      if (!pinching) s.mustOpen = false;
      pinching = false;
    }
    if (pinching && s.grab === null) {
      if (![...handStates.values()].some((other) => other.grab !== null))
        kneadCredit = 0;
      s.grab = findGrab(p.x, p.y, 78);
      if (s.grab !== null) playTouchSound();
    } else if (pinching && s.pinching) {
      const dx = s.pos.x - old.x;
      const dy = s.pos.y - old.y;
      if (deformClay(s.grab, dx, dy, 'pinch')) {
        const movement = Math.hypot(dx, dy);
        growClay(movement);
        practiceLesson('pinch', movement, s);
      }
    }
    if (!pinching) {
      if (s.grab !== null) finishPractice('pinch', s);
      s.grab = null;
      s.practiceTravel = 0;
    }
    s.pinching = pinching;
    cursors.push({ h, pos: s.pos.copy(), grab: s.grab, pinching });
  }
  for (let id of handStates.keys()) if (!seen.has(id)) handStates.delete(id);
  if (activeEdit === 'pinch' && !cursors.some((cursor) => cursor.grab !== null))
    activeEdit = null;
}
// Draw one continuous, tapered silhouette. A local mask keeps the palm and
// overlapping fingers at one opacity, even when the player makes a fist.
function handShape(points, size) {
  const path = new Path2D();
  function disc(p, radius) {
    path.moveTo(p.x + radius, p.y);
    path.arc(p.x, p.y, radius, 0, 2 * Math.PI);
    path.closePath();
  }
  function bridge(a, b, r, s) {
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    path.moveTo(a.x + nx * r, a.y + ny * r);
    path.lineTo(a.x - nx * r, a.y - ny * r);
    path.lineTo(b.x - nx * s, b.y - ny * s);
    path.lineTo(b.x + nx * s, b.y + ny * s);
    path.closePath();
  }

  const wrist = points[0];
  const across = {
    x: (points[17].x - points[5].x) * 0.29,
    y: (points[17].y - points[5].y) * 0.29,
  };
  const between = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const inner = { x: wrist.x - across.x, y: wrist.y - across.y };
  const outer = { x: wrist.x + across.x, y: wrist.y + across.y };
  const heel = between(outer, points[17], 0.47);
  const palm = [
    inner, points[1], points[2],
    ...[5, 9, 13, 17].map((i) => between(points[i], points[i + 1], 0.18)),
    { x: heel.x + across.x * 0.26, y: heel.y + across.y * 0.26 },
    outer, between(wrist, points[9], -0.09),
  ];
  // Wind every part the same way so neither mirrored hand has cutouts.
  const area = palm.reduce((sum, a, i) => {
    const b = palm[(i + 1) % palm.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0);
  if (area < 0) palm.reverse();
  // Round the heel and the sides of the palm, with a shallow web between fingers.
  const contour = [];
  let start = between(palm.at(-1), palm[0], 0.5);
  for (const [i, p] of palm.entries()) {
    const end = between(p, palm[(i + 1) % palm.length], 0.5);
    for (let j = 0; j < 4; j++) {
      const t = j / 4;
      contour.push(between(between(start, p, t), between(p, end, t), t));
    }
    start = end;
  }
  path.moveTo(contour[0].x, contour[0].y);
  for (const p of contour) path.lineTo(p.x, p.y);
  path.closePath();
  const r = size * 0.094;
  for (const [i, p] of contour.entries()) {
    disc(p, r);
    bridge(p, contour[(i + 1) % contour.length], r, r);
  }
  for (const [i, joints] of fingers.entries()) {
    const thickness = size * [1.18, 1, 1.03, 0.96, 0.83][i];
    const radii = [0.119, 0.103, 0.088, 0.076].map((r) => r * thickness);
    for (const [j, index] of joints.entries()) {
      disc(points[index], radii[j]);
      if (j) bridge(points[joints[j - 1]], points[index], radii[j - 1], radii[j]);
    }
  }
  return { path, outline: [...points, ...palm] };
}

function drawHandSilhouette(k, alpha, target = drawingContext, active = false) {
  const span = (a, b) => Math.hypot(k[a].x - k[b].x, k[a].y - k[b].y);
  const size = constrain(Math.max(span(0, 9), span(5, 17) * 1.08), 28, 290);
  const { path, outline } = handShape(k, size);
  const margin = size * 0.17 + 6;
  const left = Math.floor(Math.min(...outline.map((p) => p.x)) - margin);
  const top = Math.floor(Math.min(...outline.map((p) => p.y)) - margin);
  const w = Math.ceil(Math.max(...outline.map((p) => p.x)) + margin - left);
  const h = Math.ceil(Math.max(...outline.map((p) => p.y)) + margin - top);
  const ratio = Math.min(2, Math.max(1, target.getTransform().a));
  // Grow only when needed, rather than reallocating for every slight motion.
  if (handLayer.width < w * ratio) handLayer.width = Math.ceil(w * ratio / 64) * 64;
  if (handLayer.height < h * ratio) handLayer.height = Math.ceil(h * ratio / 64) * 64;
  const ctx = handLayer.getContext('2d');
  ctx.clearRect(0, 0, handLayer.width, handLayer.height);
  ctx.save();
  ctx.scale(ratio, ratio);
  ctx.translate(-left, -top);
  ctx.strokeStyle = '#fffef7';
  ctx.lineWidth = constrain(size * 0.036, 3, 5);
  ctx.lineJoin = 'round';
  ctx.stroke(path);
  // Erase internal seams before filling the silhouette with translucent ivory.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fill(path);
  ctx.globalCompositeOperation = 'source-over';
  const light = ctx.createLinearGradient(k[0].x, k[0].y, k[12].x, k[12].y);
  light.addColorStop(0, '#ffeed95c');
  light.addColorStop(0.52, '#fffaf091');
  light.addColorStop(1, '#ffffffed');
  ctx.fillStyle = target === drawingContext ? '#fffdf6' : light;
  ctx.fill(path);
  ctx.restore();

  target.save();
  target.globalAlpha = alpha;
  target.shadowColor = active ? '#70411f55' : '#66432940';
  target.shadowBlur = 9 * ratio;
  target.shadowOffsetY = 3 * ratio;
  target.drawImage(handLayer, 0, 0, w * ratio, h * ratio, left, top, w, h);
  target.restore();
}

function drawContact(ctx, point, held) {
  const { x, y } = screenPoint(point);
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 2;
  ctx.strokeStyle = held ? '#416346' : '#78553e';
  ctx.beginPath();
  ctx.arc(0, 0, 8, 0, Math.PI * 2);
  ctx.fillStyle = held ? '#507454' : '#fffaf188';
  ctx.fill();
  ctx.stroke();
  if (held) {
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf0';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.strokeStyle = '#fffdf0';
    ctx.stroke();
  }
  ctx.restore();
}

function drawTrackedHands() {
  if (!cameraOn || !hands.length || finished || document.querySelector('dialog[open]')) {
    handProjection.hidden = true;
    return;
  }
  if (!handProjection.isConnected) document.body.append(handProjection);
  handProjection.hidden = false;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const w = Math.round(innerWidth * ratio), h = Math.round(innerHeight * ratio);
  if (handProjection.width !== w) handProjection.width = w;
  if (handProjection.height !== h) handProjection.height = h;
  const view = studioView();
  if (projectedFrame?.hands === hands && projectedFrame.w === w && projectedFrame.h === h &&
      projectedFrame.top === view.top && projectedFrame.left === view.left && projectedFrame.zoom === view.zoom) return;
  projectedFrame = { hands, w, h, ...view };
  const ctx = handProjection.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  for (const hand of hands) {
    const cursor = cursors.find((item) => item.h === hand);
    const active = Boolean(palmState || (cursor && cursor.grab !== null));
    const joints = hand.keypoints.slice(0, 21).map(handScreenPosition);
    const overTools = pointAtControl(joints[8]) || potteryStage === 'glaze';
    drawHandSilhouette(joints, overTools ? 0.48 : active ? 0.69 : 0.85, ctx, active);
    if (!cursor || overTools) continue;
    if (cursor.pinching || active) {
      drawContact(ctx, cursor.pos, active);
    } else {
      // An open hand has no single contact point yet. Mark the two tips.
      for (const tip of [joints[4], joints[8]]) {
        ctx.beginPath();
        ctx.arc(tip.x, tip.y, 3.5, 0, 2 * Math.PI);
        ctx.fillStyle = '#59785ecc';
        ctx.fill();
        ctx.strokeStyle = '#fffdf1';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }
  }
  for (const palm of palmCursors) drawContact(ctx, palm, true);
}

const pinchGuide = [
  [-20, 48],
  [-1, 25],
  [12, 13],
  [23, 4],
  [27, -6],
  [0, -8],
  [16, -27],
  [29, -21],
  [27, -11],
  [-13, -12],
  [-8, -37],
  [-6, -51],
  [-6, -61],
  [-27, -10],
  [-28, -34],
  [-29, -49],
  [-31, -56],
  [-41, -5],
  [-46, -22],
  [-49, -32],
  [-50, -40],
];

function drawGuide() {
  if (lesson !== 'pinch' && lesson !== 'squeeze') return;
  const box = bounds();
  const y = constrain(clayY + box.cy, 105, STUDIO_HEIGHT - 185);
  const phase = (1 - cos(millis() / 415)) / 2;
  const leftEdge = clayX + box.minX;
  const rightEdge = clayX + box.maxX;
  if (lesson === 'pinch') {
    const x = constrain(leftEdge - 35 - phase * 20, 59, STUDIO_WIDTH - 58);
    drawHandSilhouette(
      pinchGuide.map(([px, py]) => ({ x: x + px, y: y + py })),
      0.94,
    );
    push();
    noFill();
    stroke('#fff');
    strokeWeight(2.5);
    circle(x + 27, y - 8, 18);
    pop();
    return;
  }

  const inward = 16 * phase;
  const left = constrain(leftEdge - 64 + inward, 57, STUDIO_WIDTH - 58);
  const right = constrain(rightEdge + 64 - inward, 57, STUDIO_WIDTH - 58);
  for (const [x, side] of [
    [left, 1],
    [right, -1],
  ]) {
    push();
    translate(x, y);
    scale(side, 1);
    const ctx = drawingContext;
    ctx.save();
    ctx.fillStyle = 'rgba(255, 255, 255, .94)';
    ctx.fill(new Path2D(fistOutline));
    ctx.strokeStyle = '#c9baaa';
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.6;
    ctx.stroke(new Path2D(fistCreases));
    ctx.restore();
    translate(0, -67);
    stroke('#fff');
    strokeWeight(3);
    line(-18, 0, 15, 0);
    line(15, 0, 7, -7);
    line(15, 0, 7, 7);
    pop();
  }
}
// 21 landmarks for an extended index finger with the other fingers folded.
const pointingGuide = [
  [-18, 46],
  [1, 23],
  [15, 16],
  [19, 7],
  [10, 1],
  [2, -10],
  [8, -29],
  [11, -46],
  [11, -60],
  [-12, -10],
  [-9, -24],
  [-1, -18],
  [-2, -1],
  [-26, -8],
  [-23, -22],
  [-17, -17],
  [-17, 0],
  [-39, -3],
  [-37, -16],
  [-31, -12],
  [-30, 3],
];

function gestureHint() {
  if (finished || lesson) return null;
  if (potteryStage === 'shape' && shapeHint && !clayIsDry()) return 'pinch';
  if (potteryStage === 'glaze' && !glazeStrokes.length) return 'paint';
  if (potteryStage === 'kiln' && kilnHint) return 'kiln';
  return null;
}

function drawGestureHint() {
  const hint = gestureHint();
  if (!hint) return;
  const box = bounds();
  const time = millis() - hintStarted;
  const phase = calmMotion.matches ? 0.45 : (time % 1900) / 1900;
  const sway = (1 - Math.cos(phase * TWO_PI)) / 2;
  const x = clayX + box.cx;
  const y = constrain(clayY + box.cy, 115, STUDIO_HEIGHT - 182);

  if (hint === 'paint') {
    const tipX = constrain(x + box.w * 0.24, 80, STUDIO_WIDTH - 65);
    const tipY = y - 33 + sway * 55;
    drawHandSilhouette(
      pointingGuide.map(([px, py]) => ({
        x: tipX + px - 11,
        y: tipY + py + 60,
      })),
      0.9,
    );
    push();
    noFill();
    stroke('#fffaf0');
    strokeWeight(2);
    circle(tipX, tipY, 20);
    pop();
    return;
  }

  const step = constrain((phase - 0.18) / 0.62, 0, 1);
  const travel = step * step * (3 - 2 * step);
  const towardKiln = hint === 'kiln';
  const pinchX = towardKiln
    ? lerp(x, kiln.x, travel)
    : clayX + box.minX - 24 + 23 * sway;
  const pinchY = towardKiln ? lerp(y, kiln.y, travel) : y;
  const aperture = towardKiln ? 0 : 12 * (1 - sway);
  const alpha = towardKiln && phase > 0.83 ? (0.88 * (1 - phase)) / 0.17 : 0.88;
  drawHandSilhouette(
    pinchGuide.map(([px, py], i) => ({
      x: pinchX + px - 27,
      y: pinchY + py + 8 + (i === 4 ? aperture : i === 8 ? -aperture : 0),
    })),
    alpha,
  );
}
// Keep the meter readable when the canvas scales down on phones.
function drawInterface() {
  const meter = document.getElementById('feel');
  const visible = potteryStage === 'shape' && !finished && !lesson && !throwState;
  if (meter.hidden === visible) meter.hidden = !visible;
  if (!visible) return;
  const amount = Math.round(softness * 100);
  const line = clayIsDry() ? 'Dry · drag water onto the clay' :
    stages[dialogueLevel] + '  ·  Softness ' + amount + '%';
  if (meter.firstElementChild.textContent === line) return;
  meter.firstElementChild.textContent = line;
  meter.querySelector('i').style.width = amount + '%';
}
function pointerOnClay(x, y) {
  const outline = sampleOutline(points);
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const a = outline[i];
    const b = outline[j];
    if (
      a.y > y !== b.y > y &&
      x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function mousePressed(event) {
  const pointer = studioPoint(mouseX, mouseY);
  if (event && (event.button !== 0 || !event.target?.matches('#studio canvas')))
    return;
  if (finished) {
    if (
      potteryStage === 'fired' &&
      pointerOnClay(pointer.x - clayX, pointer.y - clayY)
    ) {
      firedGreetingAt = millis();
    }
    return;
  }
  if (lesson === 'welcome') return;
  if (throwState) {
    beginTossGrab('mouse', pointer.x, pointer.y);
    return;
  }
  if (clayIsDry()) {
    startWaterDrag(pointer.x, pointer.y, 'mouse');
    return;
  }
  const onClay = pointerOnClay(pointer.x - clayX, pointer.y - clayY);
  if (potteryStage === 'glaze') {
    activeEdit = null;
    glazePrevious = null;
    paintMouseDown = true;
    paintAt(pointer.x, pointer.y, 'mouse');
    return;
  }
  if (potteryStage === 'kiln' && onClay) {
    kilnHint = false;
    kilnGrab = {
      source: 'mouse',
      dx: clayX - pointer.x,
      dy: clayY - pointer.y,
      startX: pointer.x,
      startY: pointer.y,
    };
    return;
  }
  if (potteryStage !== 'shape') return;
  kneadCredit = 0;
  mousePractice = {};
  mouseGrab = findGrab(pointer.x, pointer.y);
  const overClay = onClay || mouseGrab !== null;
  mouseMovingClay = Boolean(
    overClay &&
    lastClayClick &&
    millis() - lastClayClick.at <= 420 &&
    dist(pointer.x, pointer.y, lastClayClick.x, lastClayClick.y) <= 32,
  );
  lastClayClick = null;
  mousePress = overClay ? createVector(pointer.x, pointer.y) : null;
  previousMouse = createVector(pointer.x, pointer.y);
  if (mouseMovingClay || mouseGrab !== null) {
    if (!mouseMovingClay) playTouchSound();
    activeEdit = null;
    if (mouseMovingClay) mouseGrab = null;
    handStates.clear();
    palmState = null;
    palmCursors = [];
    cursors = [];
  }
}
function mouseDragged() {
  const pointer = studioPoint(mouseX, mouseY);
  if (!throwState && clayIsDry()) {
    if (waterDrag?.source === 'mouse') carryWater(pointer.x, pointer.y);
    return false;
  }
  if (throwState) {
    if (throwState.grab?.source === 'mouse') dragToss(pointer.x, pointer.y, 1);
    return false;
  }
  if (potteryStage === 'glaze' && paintMouseDown) {
    paintAt(pointer.x, pointer.y, 'mouse');
    return false;
  }
  if (potteryStage === 'kiln' && kilnGrab?.source === 'mouse') {
    moveToKiln(pointer.x, pointer.y, 1);
    return false;
  }
  if (finished || (mouseGrab === null && !mouseMovingClay)) return;
  const dx = pointer.x - previousMouse.x;
  const dy = pointer.y - previousMouse.y;
  if (mouseMovingClay) {
    const { cx, cy } = bounds();
    const start = studioPoint(28, 28);
    const end = studioPoint(innerWidth - 28, innerHeight - 28);
    const nextX = constrain(clayX + dx + cx, start.x, end.x) - cx;
    const nextY = constrain(clayY + dy + cy, start.y, end.y) - cy;
    if (nextX !== clayX || nextY !== clayY) {
      recordEdit('mouse');
      clayX = nextX;
      clayY = nextY;
    }
  } else if (deformClay(mouseGrab, dx, dy, 'mouse')) {
    const movement = Math.hypot(dx, dy);
    growClay(movement);
    practiceLesson('pinch', movement, mousePractice);
  }
  if (mousePress && dist(pointer.x, pointer.y, mousePress.x, mousePress.y) > 5)
    mousePress = null;
  previousMouse.set(pointer.x, pointer.y);
  return false;
}
function mouseReleased() {
  const pointer = studioPoint(mouseX, mouseY);
  if (waterDrag?.source === 'mouse') waterDrag = null;
  if (mouseGrab !== null) finishPractice('pinch', mousePractice);
  mousePractice = {};
  if (throwState?.grab?.source === 'mouse') releaseToss();
  paintMouseDown = false;
  if (glazePrevious?.source === 'mouse') {
    glazePrevious = null;
    activeEdit = null;
  }
  if (kilnGrab?.source === 'mouse') kilnGrab = null;
  if (activeEdit === 'mouse') activeEdit = null;
  if (
    !mouseMovingClay &&
    mousePress &&
    dist(pointer.x, pointer.y, mousePress.x, mousePress.y) <= 5
  ) {
    lastClayClick = { x: mousePress.x, y: mousePress.y, at: millis() };
  }
  mouseGrab = null;
  mouseMovingClay = false;
  mousePress = null;
}

const glazeColors = [
  ['Coral', 8, 76, 60],
  ['Amber', 38, 88, 54],
  ['Lemon', 57, 79, 55],
  ['Moss', 89, 46, 44],
  ['Jade', 157, 58, 42],
  ['Lagoon', 199, 72, 50],
  ['Iris', 260, 65, 63],
  ['Berry', 322, 63, 56],
  ['White', 0, 0, 98],
  ['Black', 0, 0, 8],
  ['Brown', 23, 54, 34],
];
const kiln = { x: 725, y: 285, entryWidth: 170, entryHeight: 150 };
const firingDuration = 3100;
let potteryStage = 'shape';
let shapeHint = true;
let kilnHint = true;
let hintStarted = 0;
let glazeStrokes = [];
let firedColors = null;
let glazeSelection = 0;
let glazePrevious = null;
let glazePointer = null;
let paintMouseDown = false;
let glazePinching = false;
let glazeIntensityGrab = null;
const defaultGlazeIntensity = 65;
let kilnGrab = null;
let firingStarted = 0;
let kilnExitAt = 0;
let firedGreetingAt = -Infinity;
let kneadCredit = 0;

function glazeCSS(hue, saturation, lightness) {
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

function setupGlazes() {
  const palette = document.getElementById('glaze-palette');
  glazeColors.forEach(([name, ...colorValues], index) => {
    const button = document.createElement('button');
    const angle = (index * 2 * Math.PI) / glazeColors.length - Math.PI / 2;
    button.type = 'button';
    button.title = name;
    button.setAttribute('aria-label', name);
    button.style.left = `${50 + Math.cos(angle) * 37}%`;
    button.style.top = `${50 + Math.sin(angle) * 37}%`;
    button.style.backgroundColor = glazeCSS(...colorValues);
    button.onclick = () => chooseGlaze(index);
    palette.append(button);
  });
  chooseGlaze(0);
}

function chooseGlaze(index) {
  glazeSelection = index;
  glazePrevious = null;
  activeEdit = null;
  const palette = document.getElementById('glaze-palette');
  [...palette.children].forEach((button, i) => {
    button.setAttribute('aria-pressed', String(i === index));
  });
  palette.parentElement.style.setProperty(
    '--selected-glaze',
    glazeCSS(...glazeColors[index].slice(1)),
  );
}

function resetPottery() {
  document.getElementById('glaze-intensity').value = defaultGlazeIntensity;
  potteryStage = 'shape';
  shapeHint = true;
  kilnHint = true;
  hintStarted = millis();
  glazeStrokes = [];
  firedColors = null;
  surfaceTexture = 'Clay';
  firingStarted = 0;
  kilnExitAt = 0;
  firedGreetingAt = -Infinity;
  kneadCredit = 0;
}

function releasePotteryInput() {
  glazePrevious = null;
  glazePointer = null;
  glazePinching = false;
  glazeIntensityGrab = null;
  kilnGrab = null;
  paintMouseDown = false;
  if (activeEdit === 'paint') activeEdit = null;
}

function updatePotteryControls() {
  syncTextureMenu();
  document.getElementById('glaze-tools').hidden =
    potteryStage !== 'glaze' || Boolean(lesson) || Boolean(throwState);
  document.getElementById('reset').disabled =
    Boolean(throwState) ||
    Boolean(lesson) ||
    potteryStage === 'firing' ||
    potteryStage === 'kiln';
  document.getElementById('help').disabled =
    Boolean(throwState) || potteryStage !== 'shape';
  const finish = document.getElementById('finish');
  finish.dataset.stage = potteryStage;
  document.getElementById('studio').dataset.stage = potteryStage;
  finish.hidden = finished && potteryStage === 'fired';
  finish.disabled =
    Boolean(throwState) || Boolean(lesson) || potteryStage === 'firing';
  finish.textContent = finished
    ? 'Restart'
    : {
        shape: 'Glaze',
        glaze: 'To the kiln',
        kiln: 'Back to glaze',
        firing: 'Firing…',
        fired: 'Save',
      }[potteryStage];
}

function canUseHistory() {
  return (
    !finished &&
    !lesson &&
    !throwState &&
    ['shape', 'glaze'].includes(potteryStage)
  );
}

function advancePottery() {
  if (finished) {
    restartClay();
    return;
  }
  if (throwState || lesson || potteryStage === 'firing') return;
  if (potteryStage === 'fired') {
    finishClay();
    return;
  }
  releaseStudioInput();
  hintStarted = millis();
  if (potteryStage === 'shape' || potteryStage === 'kiln') {
    potteryStage = 'glaze';
    setStatus(
      'Pinch a color to select it, then paint with your index finger. Mouse also works.',
    );
  } else {
    potteryStage = 'kiln';
    kilnHint = true;
    const box = bounds();
    clayX = Math.min(clayX + box.cx, 375) - box.cx;
    setStatus('Pinch and drag the clay into the kiln.');
  }
  updateStudioControls();
}

function paintAt(x, y, source) {
  const px = x - clayX;
  const py = y - clayY;
  if (!pointerOnClay(px, py)) {
    glazePrevious = null;
    if (activeEdit === 'paint') activeEdit = null;
    return;
  }
  const previous = glazePrevious?.source === source ? glazePrevious : null;
  const travel = previous
    ? Math.hypot(px - previous.x, py - previous.y)
    : Infinity;
  if (travel < 3) return;
  recordEdit('paint');
  const from = travel < 95 ? previous : { x: px, y: py };
  const intensity = document.getElementById('glaze-intensity').valueAsNumber;
  glazeStrokes.push([from.x, from.y, px, py, glazeSelection, millis(), intensity]);
  glazePrevious = { x: px, y: py, source };
}

const glazeFlowMs = 1850;
let glazeLayer;
let glazeRender;

function glazeDrift(at, now) {
  if (!Number.isFinite(at)) return 9;
  const fraction = constrain((now - at) / glazeFlowMs, 0, 1);
  return 9 * (1 - (1 - fraction) ** 3);
}

function renderGlazeLayer(box) {
  const now = firedColors ? Infinity : millis();
  const lastMark = glazeStrokes[glazeStrokes.length - 1];
  const settling =
    Number.isFinite(lastMark?.[5]) && now - lastMark[5] < glazeFlowMs;
  if (
    glazeRender?.strokes === glazeStrokes &&
    glazeRender.count === glazeStrokes.length &&
    glazeRender.colors === firedColors &&
    glazeRender.points === points &&
    !settling &&
    glazeRender.settled
  )
    return;

  glazeLayer ||= document.createElement('canvas');
  const scale = Math.min(1, 1000 / Math.max(box.w, box.h, 1));
  const pixelWidth = Math.max(1, Math.ceil(box.w * scale));
  const pixelHeight = Math.max(1, Math.ceil(box.h * scale));
  if (glazeLayer.width !== pixelWidth || glazeLayer.height !== pixelHeight) {
    glazeLayer.width = pixelWidth;
    glazeLayer.height = pixelHeight;
  }
  const layer = glazeLayer.getContext('2d');
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, pixelWidth, pixelHeight);
  layer.setTransform(
    pixelWidth / Math.max(box.w, 1),
    0,
    0,
    pixelHeight / Math.max(box.h, 1),
    (-box.minX * pixelWidth) / Math.max(box.w, 1),
    (-box.minY * pixelHeight) / Math.max(box.h, 1),
  );
  layer.lineCap = 'round';
  layer.lineJoin = 'round';

  // Draw a run of one color as a single stroke, avoiding dark seams between samples.
  for (let start = 0; start < glazeStrokes.length;) {
    const shade = glazeStrokes[start][4];
    const intensity = glazeStrokes[start][6];
    let end = start + 1;
    while (end < glazeStrokes.length) {
      const [ax, ay, bx, by, nextShade, , nextIntensity] = glazeStrokes[end];
      if (nextShade !== shade || intensity !== nextIntensity ||
          (intensity !== undefined && ax === bx && ay === by)) break;
      end++;
    }
    layer.strokeStyle =
      firedColors?.[shade] || glazeCSS(...glazeColors[shade].slice(1));

    const strength = intensity === undefined ? 1 : lerp(0.14, 1.13, intensity / 100);
    for (const [weight, opacity, flow] of [
      [25, 0.27 * strength, 1],
      [30, 0.62 * strength, 0],
    ]) {
      layer.globalAlpha = opacity;
      layer.lineWidth = weight;
      layer.beginPath();
      for (let i = start; i < end; i++) {
        const [ax, ay, bx, by, , at] = glazeStrokes[i];
        const drift = flow ? glazeDrift(at, now) : 0;
        const isDot = ax === bx && ay === by;
        layer.moveTo(ax, ay + drift);
        layer.lineTo(bx + (isDot ? 0.01 : 0), by + drift);
      }
      layer.stroke();
    }
    start = end;
  }
  glazeRender = {
    strokes: glazeStrokes,
    count: glazeStrokes.length,
    colors: firedColors,
    points,
    settled: !settling,
  };
}

function drawGlazes(ctx) {
  if (!glazeStrokes.length) return;
  const box = bounds();
  renderGlazeLayer(box);
  ctx.save();
  ctx.clip();
  // Composite the whole glaze once so the texture remains visible even after many passes.
  ctx.globalAlpha = 0.86;
  ctx.drawImage(glazeLayer, box.minX, box.minY, box.w, box.h);
  ctx.restore();
}

function glazeSwatchAt(position) {
  const palette = document.getElementById('glaze-palette');
  const { x, y } = screenPoint(position);
  const wheel = palette.getBoundingClientRect();
  if (
    x < wheel.left - 5 ||
    x > wheel.right + 5 ||
    y < wheel.top - 5 ||
    y > wheel.bottom + 5
  )
    return -1;
  let nearest = -1;
  let distance = Infinity;
  [...palette.children].forEach((button, i) => {
    const box = button.getBoundingClientRect();
    const gap = Math.hypot(
      x - box.left - box.width / 2,
      y - box.top - box.height / 2,
    );
    if (gap <= box.width / 2 + 4 && gap < distance) {
      nearest = i;
      distance = gap;
    }
  });
  return nearest;
}

function moveGlazeIntensity(position, starting) {
  const slider = document.getElementById('glaze-intensity');
  const track = slider.getBoundingClientRect();
  const { x, y } = screenPoint(position);
  const thumbInset = 8;
  const left = track.left + thumbInset;
  const span = Math.max(1, track.width - thumbInset * 2);
  const thumb = left + slider.valueAsNumber * span / 100;
  if (starting && Math.abs(x - thumb) <= 16 &&
      Math.abs(y - (track.top + track.height / 2)) <= 16) {
    glazeIntensityGrab = x - thumb;
  }
  if (glazeIntensityGrab === null) return false;
  slider.value = Math.round(constrain((x - glazeIntensityGrab - left) * 100 / span, 0, 100));
  return true;
}

function glazeWithHand(hand, tip, thumb) {
  const wasPinching = glazePinching;
  glazePinching = pinchRatio(hand) < (wasPinching ? 0.46 : 0.34);
  const midpoint = { x: (tip.x + thumb.x) / 2, y: (tip.y + thumb.y) / 2 };
  glazePointer = glazePinching ? midpoint : tip;
  if (!glazePinching) glazeIntensityGrab = null;
  if (glazePinching && moveGlazeIntensity(midpoint, !wasPinching)) {
    glazePrevious = null;
    if (activeEdit === 'paint') activeEdit = null;
    return;
  }
  const joints = hand.keypoints3D || hand.keypoints;
  const pointing = jointAngle(joints[5], joints[6], joints[7]) > 137;
  if (glazePinching || !pointing || glazeSwatchAt(tip) >= 0) {
    if (glazePinching && !wasPinching) {
      const shade = glazeSwatchAt(midpoint);
      if (shade >= 0) chooseGlaze(shade);
    }
    glazePrevious = null;
    if (activeEdit === 'paint') activeEdit = null;
    return;
  }
  paintAt(tip.x, tip.y, 'hand');
}

function potteryHands() {
  if (potteryStage === 'firing' || potteryStage === 'fired') return;
  if (paintMouseDown || kilnGrab?.source === 'mouse') return;
  const hand = kilnGrab
    ? hands.find((h) => h.handedness === kilnGrab.hand)
    : hands[0];
  if (!hand) {
    releasePotteryInput();
    if (activeEdit === 'paint') activeEdit = null;
    return;
  }
  const tip = mapFinger(hand.keypoints[8]);
  const thumb = mapFinger(hand.keypoints[4]);
  if (potteryStage === 'glaze') {
    glazeWithHand(hand, tip, thumb);
    return;
  }

  const pinchX = (tip.x + thumb.x) / 2;
  const pinchY = (tip.y + thumb.y) / 2;
  glazePointer = { x: pinchX, y: pinchY };
  if (pinchRatio(hand) >= (kilnGrab ? 0.48 : 0.34)) {
    kilnGrab = null;
  } else if (kilnGrab) {
    moveToKiln(pinchX, pinchY, 0.68);
  } else if (pointerOnClay(pinchX - clayX, pinchY - clayY)) {
    kilnHint = false;
    kilnGrab = {
      source: 'hand',
      hand: hand.handedness,
      dx: clayX - pinchX,
      dy: clayY - pinchY,
      startX: pinchX,
      startY: pinchY,
    };
  }
}

function moveToKiln(x, y, follow) {
  clayX = lerp(clayX, x + kilnGrab.dx, follow);
  clayY = lerp(clayY, y + kilnGrab.dy, follow);
  const box = bounds();
  const nearKiln = (px, py, paddingX = 0, paddingY = 0) =>
    Math.abs(px - kiln.x) <= kiln.entryWidth / 2 + paddingX &&
    Math.abs(py - kiln.y) <= kiln.entryHeight / 2 + paddingY;
  const moved = Math.hypot(x - kilnGrab.startX, y - kilnGrab.startY) >= 12;
  const centerFits = nearKiln(
    clayX + box.cx,
    clayY + box.cy,
    Math.min(65, box.w * 0.13),
    Math.min(50, box.h * 0.12),
  );
  if (moved && (centerFits || nearKiln(x, y))) {
    potteryStage = 'firing';
    firingStarted = millis();
    releaseStudioInput();
    updateStudioControls();
    setStatus('Firing your clay…');
  }
}

function firedPalette(strength, variation = () => Math.random() * 2 - 1) {
  const progress = constrain((strength - 0.15) / 0.85, 0, 1);
  return glazeColors.map(([, hue, saturation, lightness]) =>
    glazeCSS(
      hue + variation() * lerp(27, 4, progress),
      constrain(
        saturation * lerp(0.08, 0.98, progress) +
          variation() * lerp(4, 2, progress),
        0,
        100,
      ),
      constrain(
        lerp(47, lightness, progress) + variation() * lerp(8, 2, progress),
        0,
        100,
      ),
    ),
  );
}

function updateFiring() {
  if (potteryStage !== 'firing' || millis() - firingStarted < firingDuration)
    return;
  firedColors = firedPalette(softness);
  const box = bounds();
  clayX = STUDIO_WIDTH / 2 - box.cx;
  clayY = 264 - box.cy;
  potteryStage = 'fired';
  kilnExitAt = millis();
  updateStudioControls();
  finishClay();
}

function drawClayEnteringKiln() {
  const progress = (millis() - firingStarted) / 445;
  if (progress >= 1) return;
  const { cx, cy } = bounds();
  const x = clayX + cx;
  const y = clayY + cy;
  push();
  translate(lerp(x, kiln.x, progress), lerp(y, kiln.y, progress));
  scale(1 - progress);
  translate(-x, -y);
  drawClay();
  pop();
}

function drawClayLeavingKiln() {
  const progress = constrain((millis() - kilnExitAt) / 500, 0, 1);
  const easing = 1 - (1 - progress) ** 3;
  const { cx, cy } = bounds();
  const x = clayX + cx;
  const y = clayY + cy;
  push();
  translate(lerp(kiln.x, x, easing), lerp(kiln.y, y, easing));
  scale(lerp(0.28, 1, easing));
  translate(-x, -y);
  drawClay();
  pop();
}

function drawKiln() {
  const firing = potteryStage === 'firing';
  const time = (millis() - firingStarted) / 1000;
  push();
  translate(kiln.x, kiln.y);
  noStroke();
  fill('#7d584c');
  rect(-75, 48, 150, 16, 8);
  fill('#ac6052');
  rect(-83, -91, 166, 147, 65, 65, 16, 16);
  fill('#a55a4e');
  rect(38, -112, 29, 38, 6);
  fill('#d89473');
  rect(35, -116, 35, 10, 4);
  fill('#e2a183');
  rect(-63, -69, 126, 121, 53, 53, 10, 10);
  fill(firing ? '#69322a' : '#503630');
  rect(-55, -55, 110, 104, 45, 45, 8, 8);
  if (firing) {
    for (let i = -1; i <= 1; i++) {
      const flicker = sin(time * 14 + i * 2) * 10;
      fill('#e87745');
      ellipse(i * 25, 22 - flicker / 2, 34, 44 + flicker);
      fill('#ffcf78');
      ellipse(i * 25, 29 - flicker / 3, 20, 27 + flicker);
    }
    for (let i = 0; i < 4; i++) {
      const rise = (time * 43 + i * 16) % 60;
      fill(121, 105, 92, 95 * (1 - rise / 60));
      circle(54 + sin(rise / 10) * 8, -120 - rise, 10 + rise / 4);
    }
  }
  fill('#665748');
  textAlign(CENTER, CENTER);
  textFont('Georgia');
  textSize(15);
  text(firing ? 'Firing…' : 'Kiln', 0, 74);
  if (firing) {
    fill('#b78068');
    rect(-51, 91, 102, 4, 2);
    fill('#ffd59f');
    rect(-51, 91, 102 * constrain((time * 1000) / firingDuration, 0, 1), 4, 2);
  }
  pop();
}

function drawPotteryPointer() {
  const cursor = document.getElementById('glaze-hand-cursor');
  const palette = document.getElementById('glaze-palette');
  const previous = palette.querySelector('.hand-target');
  let shade = -1;
  if (glazePointer && potteryStage === 'glaze' && !lesson && !throwState) {
    const tools = palette.parentElement.getBoundingClientRect();
    const screen = screenPoint(glazePointer);
    const x = screen.x - tools.left;
    const y = screen.y - tools.top;
    cursor.hidden = x < 0 || y < 0 || x > tools.width || y > tools.height;
    if (!cursor.hidden) {
      cursor.style.left = x + 'px';
      cursor.style.top = y + 'px';
      shade = glazeSwatchAt(glazePointer);
    }
  } else {
    cursor.hidden = true;
  }
  const target = palette.children[shade];
  if (previous !== target) {
    previous?.classList.remove('hand-target');
    target?.classList.add('hand-target');
  }
  if (!glazePointer || potteryStage === 'firing') return;
  push();
  stroke('#fffaf0');
  strokeWeight(2);
  fill(
    potteryStage === 'glaze'
      ? glazeCSS(...glazeColors[glazeSelection].slice(1))
      : '#ad6c56',
  );
  circle(glazePointer.x, glazePointer.y, 14);
  pop();
}

// The face and limb anchors follow the clay's own outline, even on irregular pieces.
let characterOutline;
let characterLayout;
const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function firedCharacterLayout() {
  if (characterOutline === points) return characterLayout;
  characterOutline = points;
  const outline = sampleOutline(points);
  const box = bounds();
  let face = { x: box.cx, y: box.cy };
  let bestRoom = -Infinity;
  for (let row = 1; row < 8; row++) {
    for (let col = 1; col < 8; col++) {
      const x = box.minX + (box.w * col) / 8;
      const y = box.minY + (box.h * row) / 8;
      if (!pointerOnClay(x, y)) continue;
      const room = Math.min(
        ...outline.map((p) => Math.hypot(x - p.x, y - p.y)),
      );
      const score = room - Math.hypot(x - box.cx, y - box.cy) * 0.22;
      if (score <= bestRoom) continue;
      bestRoom = score;
      face = { x, y, room };
    }
  }

  function edgeAlong(dx, dy) {
    let limit = Infinity;
    for (let i = 0; i < outline.length; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % outline.length];
      const sx = b.x - a.x;
      const sy = b.y - a.y;
      const determinant = dx * sy - dy * sx;
      if (Math.abs(determinant) < 1e-8) continue;
      const ax = a.x - face.x;
      const ay = a.y - face.y;
      const alongRay = (ax * sy - ay * sx) / determinant;
      const alongEdge = (ax * dy - ay * dx) / determinant;
      if (alongRay >= 0 && alongEdge >= 0 && alongEdge <= 1)
        limit = Math.min(limit, alongRay);
    }
    if (!Number.isFinite(limit)) limit = 0;
    return { x: face.x + dx * limit, y: face.y + dy * limit };
  }

  characterLayout = {
    box,
    face,
    faceScale: constrain((face.room || 20) / 66, 0.25, 1),
    arms: [edgeAlong(-1, 0.08), edgeAlong(1, 0.08)],
    legs: [edgeAlong(-0.28, 1), edgeAlong(0.28, 1)],
  };
  return characterLayout;
}

function firedDanceTime() {
  return kilnExitAt ? Math.max(0, millis() - kilnExitAt - 500) : Infinity;
}

function drawFiredCharacter() {
  const { box, face, faceScale, arms, legs } = firedCharacterLayout();
  const time = firedDanceTime();
  const greetingAge = millis() - firedGreetingAt;
  const wave = time < 1450 || greetingAge < 1450;
  const waveOscillation = calmMotion.matches
    ? 0
    : sin((greetingAge < 1450 ? greetingAge : time) / 70);
  const dancing = !calmMotion.matches && time >= 1450 && time < 4150;
  const beat = dancing ? ((time - 1450) * TWO_PI) / 590 : 0;
  const envelope = dancing ? sin((PI * (time - 1450)) / 2700) : 0;
  const sway = sin(beat) * envelope;
  const hop = Math.abs(sin(beat)) * envelope;
  drawShadow();

  push();
  translate(clayX + box.cx + 13 * sway, clayY + box.cy - hop * 19);
  rotate(sway * 0.085);
  translate(-clayX - box.cx, -clayY - box.cy);

  push();
  translate(clayX, clayY);
  const ink = '#4b352c';
  const armReach = 37 * lerp(0.7, 1, faceScale);
  stroke(ink);
  strokeWeight(6);
  strokeCap(ROUND);
  noFill();
  for (const [i, anchor] of arms.entries()) {
    const side = i === 0 ? -1 : 1;
    const lifted = i === 1 && wave;
    const wristX =
      anchor.x + side * (armReach + (lifted ? 6 * waveOscillation : 6 * sway));
    const wristY =
      anchor.y + (lifted ? -54 + 6 * waveOscillation : 12 - side * sway * 25);
    bezier(
      anchor.x,
      anchor.y,
      anchor.x + side * 18,
      anchor.y + 11,
      wristX - side * 8,
      wristY + 9,
      wristX,
      wristY,
    );
    push();
    noStroke();
    fill(ink);
    circle(wristX, wristY, 11);
    pop();
  }
  for (const [i, anchor] of legs.entries()) {
    const side = i === 0 ? -1 : 1;
    const step = dancing ? Math.max(0, side * sin(beat)) * 15 : 0;
    const footX = anchor.x + side * (13 + 7 * sway);
    const footY = anchor.y + 26 - step;
    line(anchor.x, anchor.y, footX, footY);
    push();
    noStroke();
    fill(ink);
    ellipse(footX + side * 5, footY, 20, 9);
    pop();
  }
  pop();

  drawClay();
  push();
  translate(clayX + face.x, clayY + face.y);
  scale(faceScale);
  const blink = !calmMotion.matches && time < 4150 && time % 1850 > 1730;
  stroke('#fff1d9');
  strokeWeight(2);
  fill(ink);
  for (const side of [-1, 1]) {
    const x = side * 19;
    ellipse(x, -11, 11, blink ? 4 : 16);
    if (!blink) {
      push();
      noStroke();
      fill('#fff8e8');
      circle(x + 1, -14, 3);
      pop();
    }
  }
  noStroke();
  fill('#dc8d76');
  ellipse(-27, 4, 11, 5);
  ellipse(27, 4, 11, 5);
  noFill();
  stroke('#fff1d9');
  strokeWeight(2);
  bezier(0, -4, -3, -1, -3, 1, 1, 1);
  strokeWeight(5);
  bezier(-12, 7, -7, 20, 7, 20, 12, 7);
  stroke(ink);
  strokeWeight(2.8);
  bezier(-12, 7, -7, 20, 7, 20, 12, 7);
  pop();
  pop();
}

const tossTarget = { x: 753, y: 163, radius: 75 };
const tossDuration = 650;
let throwState = null;

function startThrow() {
  if (!canUseHistory()) return;
  releaseStudioInput();
  throwState = {
    originX: clayX,
    originY: clayY,
    started: millis(),
    grab: null,
    flight: null,
  };
  setStatus('Pinch or click the clay, carry it to the ring, then let go.');
  updateStudioControls();
}

function cancelThrow() {
  if (!throwState || throwState.flight) return;
  clayX = throwState.originX;
  clayY = throwState.originY;
  throwState = null;
  releaseStudioInput();
  setStatus('Keep shaping, or try a different texture.');
  updateStudioControls();
}

function beginTossGrab(source, x, y, hand) {
  if (
    throwState.flight ||
    throwState.grab ||
    !pointerOnClay(x - clayX, y - clayY)
  )
    return;
  throwState.grab = {
    source,
    hand,
    startX: x,
    startY: y,
    offsetX: clayX - x,
    offsetY: clayY - y,
    clayX,
    clayY,
    x,
    y,
  };
}

function dragToss(x, y, easing) {
  const grab = throwState.grab;
  grab.x = x;
  grab.y = y;
  clayX = lerp(clayX, x + grab.offsetX, easing);
  clayY = lerp(clayY, y + grab.offsetY, easing);
}

function tossReady(grab) {
  return (
    Math.hypot(grab.x - tossTarget.x, grab.y - tossTarget.y) <=
      tossTarget.radius &&
    Math.hypot(grab.x - grab.startX, grab.y - grab.startY) >= 28
  );
}

function dropTossGrab() {
  const grab = throwState.grab;
  if (!grab) return;
  clayX = grab.clayX;
  clayY = grab.clayY;
  throwState.grab = null;
}

function releaseToss() {
  const { grab } = throwState;
  if (!grab) return;
  if (tossReady(grab)) {
    const { cx, cy } = bounds();
    throwState.flight = { at: millis(), x: clayX + cx, y: clayY + cy };
    setStatus('There it goes!');
    throwState.grab = null;
    updateStudioControls();
  } else {
    dropTossGrab();
  }
}

function trackTossHands() {
  if (throwState.flight || throwState.grab?.source === 'mouse') return;
  const grab = throwState.grab;
  const hand = grab ? hands.find((h) => h.handedness === grab.hand) : hands[0];
  if (!hand) {
    dropTossGrab();
    return;
  }
  if (pinchRatio(hand) >= (grab ? 0.48 : 0.34)) {
    if (grab) releaseToss();
    return;
  }
  const a = mapFinger(hand.keypoints[4]);
  const b = mapFinger(hand.keypoints[8]);
  const x = (a.x + b.x) / 2;
  const y = (a.y + b.y) / 2;
  if (grab) dragToss(x, y, 0.68);
  else beginTossGrab('hand', x, y, hand.handedness);
}

function updateToss() {
  if (!throwState?.flight || millis() - throwState.flight.at < tossDuration)
    return;
  const { originX, originY } = throwState;
  throwState = null;
  clayX = originX;
  clayY = originY;
  recordEdit('reset');
  resetClay();
  setStatus('A fresh piece of clay.');
  updateStudioControls();
}

function drawTossFlight() {
  const { at, x, y } = throwState.flight;
  const progress = constrain((millis() - at) / tossDuration, 0, 1);
  const travel = 1 - (1 - progress) ** 2;
  if (calmMotion.matches) return;
  push();
  translate(
    lerp(x, STUDIO_WIDTH + 30, travel),
    lerp(y, 34, travel) - 35 * sin(PI * progress),
  );
  rotate(progress * 0.6);
  scale(lerp(1, 0.04, travel));
  translate(-x, -y);
  drawClay();
  pop();
}

function drawTossGuide() {
  if (throwState.flight) return;
  const grab = throwState.grab;
  push();
  noFill();
  stroke(grab && tossReady(grab) ? '#547c69' : '#fff9eb');
  strokeWeight(2.5);
  drawingContext.setLineDash([5, 7]);
  circle(tossTarget.x, tossTarget.y, tossTarget.radius * 2);
  drawingContext.setLineDash([]);
  noStroke();
  fill('#665748');
  textAlign(CENTER, CENTER);
  textSize(15);
  text(
    grab && tossReady(grab) ? 'Let go here' : 'Toss here',
    tossTarget.x,
    tossTarget.y - tossTarget.radius - 11,
  );
  pop();
  if (grab) return;
  const { cx, cy } = bounds();
  const phase = calmMotion.matches
    ? 0.4
    : ((millis() - throwState.started) % 2050) / 2050;
  const t = constrain((phase - 0.15) / 0.68, 0, 1);
  const x = lerp(clayX + cx, tossTarget.x, t);
  const y = lerp(clayY + cy, tossTarget.y, t) - 32 * sin(PI * t);
  drawHandSilhouette(
    pinchGuide.map(([px, py]) => ({
      x: x + px - 27,
      y: y + py + 8,
    })),
    phase > 0.85 ? (0.9 * (1 - phase)) / 0.15 : 0.9,
  );
}
