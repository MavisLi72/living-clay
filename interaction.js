const dryDelay = 15000;
const dryDuration = 45000;
let moistureLoss = 0;
let lastKneadAt = 0;
let lastMoistureFrame = 0;
let waterDrag = null;
let speech = null;
let lastSpeechSide = -1;
let lastClayLine = -Infinity;
let soundContext;
const touchSoundBuffers = new Map();
let soundVariation = 0;
let lastTouchSound = -Infinity;

function clearMoisture(loss = 0) {
  moistureLoss = loss;
  lastKneadAt = lastMoistureFrame = millis();
  waterDrag = null;
  updateSoftness();
}

function updateSoftness() {
  softness =
    constrain(0.15 + interaction * 0.00065, 0.15, 1) * (1 - moistureLoss);
}

function clayIsDry() {
  return potteryStage === 'shape' && moistureLoss >= 1;
}

function updateMoisture() {
  const now = millis();
  const dryingTime = now - Math.max(lastMoistureFrame, lastKneadAt + dryDelay);
  lastMoistureFrame = now;
  if (
    finished ||
    lesson ||
    throwState ||
    potteryStage !== 'shape' ||
    dryingTime <= 0 ||
    moistureLoss >= 1
  )
    return;
  moistureLoss = Math.min(1, moistureLoss + dryingTime / dryDuration);
  updateSoftness();
  if (!clayIsDry()) return;
  releaseStudioInput();
  speakClay('I’m dry. A little water?');
  setStatus('Drag the water drop onto the clay to soften it.');
}

function waterHome() {
  const { cx } = bounds();
  const preferred =
    clayX + cx < STUDIO_WIDTH / 2 ? [STUDIO_WIDTH - 166, 166] : [166, STUDIO_WIDTH - 166];
  const choices = preferred.flatMap((x) =>
    [145, 355, 455].map((y) => ({ x, y })),
  );
  return (
    choices.find(
      ({ x, y }) =>
        !pointerOnClay(x - clayX, y - clayY) && findGrab(x, y, 38) === null,
    ) || choices[0]
  );
}

function startWaterDrag(x, y, source, hand) {
  const home = waterHome();
  if (Math.hypot(x - home.x, y - home.y) <= 49)
    waterDrag = { x, y, startX: x, startY: y, source, hand };
}

function carryWater(x, y) {
  waterDrag.x = x;
  waterDrag.y = y;
  if (Math.hypot(x - waterDrag.startX, y - waterDrag.startY) < 18) return;
  if (!pointerOnClay(x - clayX, y - clayY) && findGrab(x, y, 15) === null)
    return;
  activeEdit = null;
  recordEdit('water');
  activeEdit = null;
  clearMoisture();
  handStates.clear();
  speakClay('Ah, much better!');
  setStatus('Soft again. Keep shaping.');
}

function trackWaterHands() {
  if (waterDrag?.source === 'mouse') return;
  const hand = waterDrag
    ? hands.find((h) => h.handedness === waterDrag.hand)
    : hands[0];
  if (!hand || pinchRatio(hand) >= (waterDrag ? 0.48 : 0.34)) {
    waterDrag = null;
    return;
  }
  const thumb = mapFinger(hand.keypoints[4]);
  const tip = mapFinger(hand.keypoints[8]);
  const x = (tip.x + thumb.x) / 2;
  const y = (tip.y + thumb.y) / 2;
  if (waterDrag) carryWater(x, y);
  else startWaterDrag(x, y, 'hand', hand.handedness);
}

function drawWaterDrop() {
  const { x, y } = waterDrag || waterHome();
  push();
  translate(x, y);
  stroke('#508b9e');
  strokeWeight(2);
  fill('#9bd6e2');
  beginShape();
  vertex(0, -25);
  bezierVertex(6, -13, 22, -1, 22, 11);
  bezierVertex(22, 37, -22, 37, -22, 11);
  bezierVertex(-22, -1, -6, -13, 0, -25);
  endShape(CLOSE);
  noStroke();
  fill('#f0ffff');
  ellipse(-8, 7, 5, 13);
  if (!waterDrag) {
    fill('#4b6971');
    textAlign(CENTER, CENTER);
    textSize(15);
    text('Water', 0, 44);
  }
  pop();
}

function drawDryClay(ctx, box) {
  if (!moistureLoss || potteryStage !== 'shape') return;
  ctx.save();
  ctx.clip();
  ctx.globalAlpha = moistureLoss * 0.33;
  ctx.fillStyle = '#e1d4be';
  ctx.fillRect(box.minX, box.minY, box.w, box.h);
  if (moistureLoss > 0.65) {
    ctx.globalAlpha = (moistureLoss - 0.65) * 1.9;
    ctx.strokeStyle = '#685444';
    ctx.lineWidth = 1.6;
    const cracks = [
      [0.2, 0.24, 0.28, 0.31, 0.26, 0.41, 0.33, 0.48],
      [0.64, 0.14, 0.62, 0.26, 0.69, 0.35, 0.65, 0.47],
      [0.4, 0.83, 0.47, 0.7, 0.57, 0.72, 0.63, 0.62],
    ];
    for (const path of cracks) {
      ctx.beginPath();
      for (let i = 0; i < path.length; i += 2) {
        ctx[i ? 'lineTo' : 'moveTo'](
          box.minX + box.w * path[i],
          box.minY + box.h * path[i + 1],
        );
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

function speakClay(line) {
  speech = { line, at: millis(), preferred: (lastSpeechSide + 1) % 4 };
  document.getElementById('clay-speech').textContent = line;
}

function respondToKnead() {
  if (lesson) return;
  const now = millis();
  if (now - lastClayLine < 4600) return;
  lastClayLine = now;
  const lines = messages[Math.max(0, dialogueLevel)];
  speakClay(lines[dialogueIndex++ % lines.length]);
}

function placeSpeechBubble(box, w, h, preferred) {
  const gap = 23;
  const gutter = 18;
  const floor = STUDIO_HEIGHT - 112 - gutter;
  const centerX = constrain(
    clayX + box.cx,
    gutter + w / 2,
    STUDIO_WIDTH - gutter - w / 2,
  );
  const centerY = constrain(clayY + box.cy - h / 2, gutter, floor - h);
  const positions = [
    { x: centerX, y: clayY + box.minY - h - gap },
    { x: clayX + box.maxX + w / 2 + gap, y: centerY },
    { x: centerX, y: clayY + box.maxY + gap },
    { x: clayX + box.minX - w / 2 - gap, y: centerY },
  ];
  for (let step = 0; step < 4; step++) {
    const side = (preferred + step) % 4;
    const { x, y } = positions[side];
    if (
      x - w / 2 >= gutter &&
      x + w / 2 <= STUDIO_WIDTH - gutter &&
      y >= gutter &&
      y + h <= floor
    )
      return { x, y, side };
  }
  // A piece can fill the entire studio. The footer stays clear of its silhouette.
  return {
    x: constrain(centerX, gutter + w / 2, STUDIO_WIDTH - w / 2 - 150),
    y: STUDIO_HEIGHT - h - 15,
    side: 4,
  };
}

function drawSpeechBubble() {
  const fired = potteryStage === 'fired';
  if (
    !fired &&
    (!speech ||
      millis() - speech.at > 3600 ||
      lesson ||
      throwState ||
      potteryStage !== 'shape')
  )
    return;
  const line = fired
    ? firedDanceTime() < 4150 || millis() - firedGreetingAt < 1850
      ? 'Hi, friend!'
      : 'We made this!'
    : speech.line;
  const box = bounds();
  push();
  textFont('Nunito');
  const fontSize = constrain(16 / studioView().zoom, 16, 31);
  const leading = Math.ceil(fontSize * 1.23);
  textSize(fontSize);
  const lines = [''];
  for (const word of line.split(' ')) {
    const i = lines.length - 1;
    const next = lines[i] ? lines[i] + ' ' + word : word;
    if (lines[i] && textWidth(next) > 14 * fontSize) lines.push(word);
    else lines[i] = next;
  }
  const w = Math.max(112, ...lines.map((line) => textWidth(line) + 30));
  const boxHeight = 24 + leading * lines.length;
  const preferred = fired ? (line === 'Hi, friend!' ? 1 : 3) : speech.preferred;
  const placement = placeSpeechBubble(box, w, boxHeight, preferred);
  if (!fired && placement.side < 4) lastSpeechSide = placement.side;
  const age = fired ? 250 : millis() - speech.at;
  const nudge = calmMotion.matches ? 0 : 5 * (1 - constrain(age / 175, 0, 1));
  const { x, y, side } = placement;
  translate(
    x + (side === 1 ? nudge : side === 3 ? -nudge : 0),
    y + (side === 2 ? nudge : -nudge),
  );
  stroke('#d2bfaa');
  strokeWeight(1);
  fill('#fff9ed');
  rect(-w / 2, 0, w, boxHeight, 12);
  noStroke();
  if (side === 0 || side === 2) {
    const base = side === 0 ? boxHeight - 2 : 2;
    const tip = side === 0 ? boxHeight + 9 : -9;
    triangle(-8, base, 8, base, 0, tip);
  } else if (side === 1 || side === 3) {
    const base = side === 1 ? -w / 2 + 2 : w / 2 - 2;
    const tip = side === 1 ? -w / 2 - 9 : w / 2 + 9;
    triangle(
      base,
      boxHeight / 2 - 7,
      base,
      boxHeight / 2 + 7,
      tip,
      boxHeight / 2,
    );
  }
  fill('#54443a');
  textAlign(CENTER, CENTER);
  for (const [i, row] of lines.entries()) text(row, 0, 12 + (i + 0.5) * leading);
  pop();
}

function setupTouchSounds() {
  const button = document.getElementById('touch-sound');
  async function unlockSound() {
    if (button.getAttribute('aria-pressed') !== 'true') return;
    try {
      soundContext ||= new (window.AudioContext || window.webkitAudioContext)();
      if (soundContext.state !== 'running') await soundContext.resume();
      prefetchTouchSounds();
    } catch {
      button.setAttribute('aria-pressed', 'false');
      button.textContent = 'Touch sounds unavailable';
    }
  }

  // Hand tracking itself is not a browser user gesture. Unlock audio on an actual interaction.
  window.addEventListener('pointerdown', unlockSound, {
    capture: true,
    passive: true,
  });
  window.addEventListener('click', unlockSound, { capture: true });
  window.addEventListener('keydown', unlockSound, { capture: true });
  button.onclick = async () => {
    const on = button.getAttribute('aria-pressed') !== 'true';
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Touch sounds on' : 'Touch sounds off';
    if (on) {
      await unlockSound();
      playTouchSound();
    }
  };
}

function highlightStudioTools() {
  const toolbar = document.getElementById('studio-controls');
  toolbar.classList.remove('show-tool-hints');
  requestAnimationFrame(() =>
    requestAnimationFrame(() => toolbar.classList.add('show-tool-hints')),
  );
}

function touchSoundsOn() {
  return (
    document.getElementById('touch-sound').getAttribute('aria-pressed') ===
    'true'
  );
}

function touchSample(name, take) {
  const identifier = `${name.toLowerCase()}-${take}`;
  if (!touchSoundBuffers.has(identifier)) {
    const loading = fetch(
      `sounds/${identifier}.wav${name === 'Clay' ? '?v=wet-squelch-1' : ['Glass', 'Water', 'Jelly'].includes(name) ? '?v=glass-water-jelly-1' : ['Wood', 'Sponge', 'Bread'].includes(name) ? '?v=material-recordings-1' : ''}`,
    )
      .then((response) => {
        if (!response.ok) throw new Error('Could not load clay sound.');
        return response.arrayBuffer();
      })
      .then((bytes) => soundContext.decodeAudioData(bytes))
      .catch((error) => {
        touchSoundBuffers.delete(identifier);
        console.warn(error.message);
        return null;
      });
    touchSoundBuffers.set(identifier, loading);
  }
  return touchSoundBuffers.get(identifier);
}

function prefetchTouchSounds() {
  if (soundContext?.state !== 'running' || !touchSoundsOn()) return;
  touchSample(surfaceTexture, 1);
  touchSample(surfaceTexture, 2);
}

async function playTouchSound() {
  if (
    soundContext?.state !== 'running' ||
    !touchSoundsOn() ||
    millis() - lastTouchSound <
      (['Clay', 'Wood', 'Sponge', 'Bread', 'Glass', 'Water', 'Jelly'].includes(surfaceTexture)
        ? 470
        : 255)
  )
    return;
  lastTouchSound = millis();
  const name = surfaceTexture;
  const started = lastTouchSound;
  const buffer = await touchSample(name, 1 + (soundVariation++ % 2));
  if (
    !buffer ||
    !touchSoundsOn() ||
    soundContext?.state !== 'running' ||
    name !== surfaceTexture ||
    millis() - started > 450
  )
    return;
  const sound = soundContext.createBufferSource();
  const volume = soundContext.createGain();
  sound.buffer = buffer;
  sound.playbackRate.value = 0.97 + Math.random() * 0.06;
  volume.gain.value = 0.63;
  sound.connect(volume).connect(soundContext.destination);
  sound.onended = () => {
    sound.disconnect();
    volume.disconnect();
  };
  sound.start();
}
