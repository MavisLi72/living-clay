// The shared room where finished friends live. Residents are stored as a small
// picture of the body plus joint positions, so they can walk and wave.
const spriteSize = 256;
const LOCAL_ROOM_KEY = 'living-clay.room.v1';
const ROOM_SIZE = 10;
const MAX_PICTURE = 190_000;
const INK = '#3b2820';
const calmMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let studio;
let roomRequest;
let activeVisitorId = null;
let joining = false;
let roomAnimation;
let roomNumber = 1;
let roomCount = 1;

function roomEndpoint() {
  return document.querySelector('meta[name="living-room-api"]').content.trim();
}

function localRoom() {
  try {
    const entries = JSON.parse(localStorage.getItem(LOCAL_ROOM_KEY));
    return Array.isArray(entries) ? entries : [];
  } catch {
    return [];
  }
}

const within = (value, low, high) => Math.min(high, Math.max(low, value));

function makeClaySprite() {
  const { turn, points, faceSize } = studio.character.joints;
  const { canvas, spots, pixelsPerUnit } = studio.stage.portrait(spriteSize, { bare: true, turn, marks: points });
  const [leftArm, rightArm, leftLeg, rightLeg, face] = spots.map((spot) => spot.map((n) => within(n, 0, 256)));
  return {
    canvas,
    rig: {
      arms: [leftArm, rightArm],
      legs: [leftLeg, rightLeg],
      face,
      faceScale: within((0.2 * faceSize * pixelsPerUnit) / 19, 0.25, 1.1),
      unit: within(pixelsPerUnit / 110, 0.5, 1.05),
    },
  };
}

// The room accepts pictures up to a fixed size. Grainy surfaces compress badly,
// so round their colours a little more until they fit.
function pictureOf(canvas) {
  let picture = canvas.toDataURL('image/png');
  const ctx = canvas.getContext('2d');
  for (const step of [6, 12, 20, 32]) {
    if (picture.length <= MAX_PICTURE) break;
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const rounded = pixels.data.map((n, i) => (i % 4 === 3 ? n : Math.round(n / step) * step));
    ctx.putImageData(new ImageData(rounded, canvas.width, canvas.height), 0, 0);
    picture = canvas.toDataURL('image/png');
  }
  return picture;
}

function fillOval(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function renderRoomClay(ctx, body, rig, step = 0, wave = null, waveSide = 1) {
  const { arms, legs, face, faceScale, unit } = rig;
  const ink = INK;
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineWidth = 6 * unit;
  for (const [i, [x, y]] of arms.entries()) {
    const side = i ? 1 : -1;
    const greeting = side === waveSide && wave !== null;
    const wristX = x + side * (31 + (greeting ? wave * 9 : step * 4)) * unit;
    const wristY =
      y + (greeting ? -46 + wave * 8 : 12 - side * step * 9) * unit;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(
      x + side * 15 * unit,
      y + 10 * unit,
      wristX - side * 8 * unit,
      wristY + 9 * unit,
      wristX,
      wristY,
    );
    ctx.stroke();
    fillOval(ctx, wristX, wristY, 5 * unit, 5 * unit);
  }
  for (const [i, [x, y]] of legs.entries()) {
    const side = i ? 1 : -1;
    const footX = x + side * (14 + side * step * 8) * unit;
    const footY = y + (24 - Math.max(0, side * step) * 12) * unit;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(footX, footY);
    ctx.stroke();
    fillOval(ctx, footX + side * 4 * unit, footY, 9 * unit, 4 * unit);
  }
  ctx.drawImage(body, 0, 0, spriteSize, spriteSize);
  ctx.translate(...face);
  ctx.scale(faceScale, faceScale);
  for (const side of [-1, 1]) {
    const x = side * 19;
    ctx.fillStyle = ink;
    fillOval(ctx, x, -11, 5.5, 8);
    ctx.strokeStyle = '#fff1d9';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff8e8';
    fillOval(ctx, x + 1, -14, 1.5, 1.5);
    ctx.fillStyle = '#dc8d76';
    fillOval(ctx, side * 27, 4, 5.5, 2.5);
  }
  ctx.strokeStyle = '#fff1d9';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -4);
  ctx.bezierCurveTo(-3, -1, -3, 1, 1, 1);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-12, 7);
  ctx.bezierCurveTo(-7, 20, 7, 20, 12, 7);
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2.8;
  ctx.stroke();
  ctx.restore();
}

async function downloadClay() {
  if (studio.scene !== 'fired') return;
  const { canvas } = studio.stage.portrait(1600);
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return studio.onNotice('Your clay could not be saved as a picture. Try again.');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = 'living-clay.png';
  link.href = url;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function setRoomStatus(message) {
  document.getElementById('room-status').textContent = message;
}

function showRoomPage(residents, number, total) {
  roomCount = total;
  roomNumber = number;
  document.getElementById('room-title').textContent = total > 1 ? `Clay Room ${number}` : 'Clay Room';
  document.getElementById('room-next').hidden = total < 2;
  renderRoom(residents);
}

const roomScenes = ['tide', 'meadow', 'moon'];
function changeRoomScene() {
  const floor = document.getElementById('room-floor');
  const choices = roomScenes.filter((scene) => scene !== floor.dataset.scene);
  const scene = choices[Math.floor(Math.random() * choices.length)];
  floor.dataset.scene = scene;
  const picture = new Image();
  picture.onload = () => {
    if (floor.dataset.scene === scene) floor.style.backgroundImage = `url("${picture.src}")`;
  };
  picture.src = `rooms/${scene}.webp`;
}

function walkTo(actor, x, y, at, duration) {
  actor.move = { fromX: actor.x, fromY: actor.y, targetX: x, targetY: y, at, duration };
}

// Pick two neighbours and let them meet on the same strip of floor.
// Positions stay normalized so an encounter survives a window resize.
function meetNeighbours(actors, floor, time) {
  const ready = actors.filter((a) => a.body.naturalWidth && time > a.freeAt && time - a.waveAt > 2500);
  if (ready.length < 2) return false;
  const span = Math.max(1, floor.clientWidth - actors[0].card.offsetWidth - 24);
  const depth = Math.max(1, floor.clientHeight * 0.69 - actors[0].card.offsetHeight - 18);
  const first = ready.splice(Math.floor(Math.random() * ready.length), 1)[0];
  const distance = (a) => Math.hypot((a.x - first.x) * span, (a.y - first.y) * depth);
  const second = ready.sort((a, b) => distance(a) - distance(b))[0];
  const pair = [first, second].sort((a, b) => a.x - b.x);
  const gap = Math.min(0.46, first.card.offsetWidth * 0.5 / span);
  const middle = Math.max(gap, Math.min(1 - gap, (first.x + second.x) / 2));
  const y = (first.y + second.y) / 2;
  const at = time + Math.min(1650, 500 + distance(second) * 1.8);
  const dance = Math.random() < 0.45;
  const lines = dance ? ['Dance?', 'Yes!'] : Math.random() < 0.5 ? ['Hey!', 'Hi!'] : ['Hi!', 'Hello!'];
  const until = at + (dance ? 3000 : 2350);
  for (const [i, actor] of pair.entries()) {
    const side = i ? -1 : 1;
    walkTo(actor, middle - side * gap, y, time, at - time);
    actor.visit = { at, until, dance, side, partner: pair[1 - i], line: lines[i], delay: i * 620 };
    actor.restedUntil = until;
    actor.freeAt = until + 3200;
  }
  return until;
}

function endVisit(actor, time) {
  if (!actor.visit) return;
  for (const friend of [actor, actor.visit.partner]) {
    friend.visit = null;
    friend.move = null;
    friend.restedUntil = time;
  }
}

function loadRoomPage() {
  changeRoomScene();
  if (roomEndpoint()) {
    refreshRoom();
    return;
  }
  const entries = localRoom();
  const total = Math.max(1, Math.ceil(entries.length / ROOM_SIZE));
  const number = Math.min(roomNumber, total);
  const offset = (number - 1) * ROOM_SIZE;
  showRoomPage(entries.slice(offset, offset + ROOM_SIZE), number, total);
}

function showRoom() {
  const dialog = document.getElementById('living-room');
  if (dialog.open) return;
  studio.releaseTools();
  dialog.showModal();
  loadRoomPage();
}

function closeRoom() {
  cancelAnimationFrame(roomAnimation);
  roomRequest?.abort();
  roomRequest = null;
  document.getElementById('room-floor').replaceChildren();
  studio.wake();
}

async function refreshRoom() {
  const controller = new AbortController();
  roomRequest?.abort();
  roomRequest = controller;
  cancelAnimationFrame(roomAnimation);
  setRoomStatus('');
  try {
    const endpoint = new URL(roomEndpoint(), location.href);
    endpoint.searchParams.set('room', roomNumber);
    const response = await fetch(endpoint, { signal: controller.signal });
    if (!response.ok) throw new Error('Room request failed.');
    const { residents, room = 1, totalRooms = 1 } = await response.json();
    if (!controller.signal.aborted) showRoomPage(residents, room, totalRooms);
  } catch (error) {
    if (!controller.signal.aborted) {
      console.warn('Could not open the Clay Room.', error);
      setRoomStatus('The room can’t be reached right now. Try again in a minute.');
    }
  } finally {
    if (roomRequest === controller) roomRequest = null;
  }
}

function renderRoom(entries) {
  const floor = document.getElementById('room-floor');
  floor.replaceChildren();
  cancelAnimationFrame(roomAnimation);
  const columns = Math.min(entries.length, floor.clientWidth < 500 ? 3 : 5);
  const rows = Math.ceil(entries.length / Math.max(1, columns));
  floor.classList.toggle('crowded', rows > 1);
  const now = performance.now();
  const actors = entries.map((entry, index) => {
    const card = document.createElement('button');
    const name = document.createElement('span');
    const greeting = document.createElement('span');
    const canvas = document.createElement('canvas');
    const body = new Image();
    card.type = 'button';
    card.className = 'room-clay';
    card.setAttribute('aria-label', 'Greet ' + entry.name);
    name.className = 'room-name';
    name.textContent = entry.name;
    greeting.className = 'room-greeting';
    greeting.textContent = 'Hi!';
    greeting.hidden = true;
    canvas.width = canvas.height = spriteSize;
    canvas.setAttribute('aria-hidden', 'true');
    card.append(name, canvas, greeting);
    floor.append(card);
    const actor = {
      card,
      greeting,
      body,
      ctx: canvas.getContext('2d'),
      rig: entry.rig,
      x: ((index % columns) + 0.5) / columns,
      y: rows === 1 ? 0.5 : 0.05 + 0.9 * Math.floor(index / columns) / (rows - 1),
      restedUntil: now + 350 + Math.random() * 1700,
      waveAt: -Infinity,
      freeAt: now,
      visit: null,
      pace: 0.8 + Math.random() * 0.45,
      move: null,
      pose: null,
    };
    body.src = entry.body;
    card.onpointerenter = (event) => {
      if (event.pointerType !== 'mouse' || actor.visit) return;
      actor.move = null;
      actor.restedUntil = Math.max(actor.restedUntil, performance.now() + 420);
    };
    card.onclick = () => {
      actor.waveAt = performance.now();
      endVisit(actor, actor.waveAt);
      greeting.textContent = 'Hi!';
      actor.restedUntil = actor.waveAt + 2350;
      actor.move = null;
      greeting.hidden = false;
    };
    return actor;
  });
  setRoomStatus(entries.length ? '' : 'Nobody’s here yet. Fire a clay and bring it in.');
  if (!actors.length) return;

  let nextVisit = now + 1400;
  function animate(time) {
    const walking = !calmMotion.matches;
    if (walking && actors.length > 1 && time >= nextVisit) {
      const until = meetNeighbours(actors, floor, time);
      nextVisit = until ? until + 1200 + Math.random() * 1500 : time + 500;
    }
    for (const actor of actors) {
      if (actor.visit && (!walking || time >= actor.visit.until)) endVisit(actor, time);
      const visit = actor.visit;
      const age = visit ? time - visit.at : -1;
      const waveAge = visit ? age - visit.delay : time - actor.waveAt;
      const greeting = waveAge >= 0 && waveAge < (visit ? 1150 : 1850);
      if (greeting && actor.greeting.textContent !== (visit?.line ?? 'Hi!'))
        actor.greeting.textContent = visit?.line ?? 'Hi!';
      actor.greeting.hidden = !greeting;
      if (!walking) {
        actor.move = null;
      } else if (!actor.move && !greeting && time > actor.restedUntil) {
        // Walk toward an open patch instead of piling up on another friend.
        let targetX, targetY;
        for (let attempt = 0; attempt < 8; attempt++) {
          targetX = Math.random();
          targetY = Math.random();
          if (actors.every((other) => other === actor || Math.hypot(
            (targetX - (other.move?.targetX ?? other.x)) * floor.clientWidth,
            (targetY - (other.move?.targetY ?? other.y)) * floor.clientHeight * 0.4,
          ) > actor.card.offsetWidth * 1.1)) break;
        }
        const distance = Math.hypot(targetX - actor.x, targetY - actor.y);
        walkTo(actor, targetX, targetY, time, (1400 + distance * 2200) / actor.pace);
      }
      let step = 0;
      if (actor.move) {
        const move = actor.move;
        const t = Math.min(1, (time - move.at) / move.duration);
        actor.x = move.fromX + (move.targetX - move.fromX) * t;
        actor.y = move.fromY + (move.targetY - move.fromY) * t;
        step =
          Math.sin(((time - move.at) * actor.pace) / 78) *
          Math.min(1, (1 - t) * 9);
        if (t >= 1) {
          actor.move = null;
          actor.restedUntil = actor.visit?.until ?? time + 750 + Math.random() * 1900;
        }
      }
      const left =
        12 +
        actor.x * Math.max(0, floor.clientWidth - actor.card.offsetWidth - 24);
      const availableHeight = floor.clientHeight - actor.card.offsetHeight - 18;
      // Leave the back wall clear while keeping the whole character in view.
      const back = Math.max(0, Math.min(floor.clientHeight * 0.31, availableHeight));
      const top = back + actor.y * Math.max(0, availableHeight - back);
      // Two hops in time, with each friend leaning toward the other.
      const beat = visit?.dance && age > 1250 ? (age - 1250) / 1750 : 0;
      const side = visit?.side ?? 1;
      const hop = Math.abs(Math.sin(beat * Math.PI * 2));
      if (beat) step = side * Math.sin(beat * Math.PI * 4);
      const lean = age > 0 ? side * (4 + hop * 6) * Math.min(1, age / 180, (visit.until - time) / 180) : 0;
      const lift = Math.abs(step) * 3 + hop * actor.card.offsetWidth * 0.14;
      actor.card.style.transform = `translate(${left}px, ${top - lift}px) rotate(${lean}deg)`;
      actor.card.style.zIndex = String(Math.round(top) + (greeting || age >= 0 ? floor.clientHeight : 0));
      const wave = waveAge >= 0 && waveAge < (visit ? 950 : 1350)
        ? walking ? Math.sin(waveAge / 60) : 0
        : null;
      const pose = `${step.toFixed(1)}:${wave?.toFixed(1) ?? ''}:${side}`;
      if (
        actor.body.complete &&
        actor.body.naturalWidth &&
        actor.pose !== pose
      ) {
        actor.pose = pose;
        actor.ctx.clearRect(0, 0, spriteSize, spriteSize);
        renderRoomClay(actor.ctx, actor.body, actor.rig, step, wave, side);
      }
    }
    roomAnimation = requestAnimationFrame(animate);
  }

  roomAnimation = requestAnimationFrame(animate);
}

function showJoinRoom() {
  const form = document.getElementById('join-room-form');
  form.reset();
  document.getElementById('join-error').textContent = '';
  document.getElementById('join-submit').textContent = roomEndpoint() ? 'Join the public room' : 'Join the room';
  const portrait = document.getElementById('join-portrait').getContext('2d');
  portrait.clearRect(0, 0, 256, 256);
  portrait.drawImage(studio.stage.portrait(512).canvas, 0, 0, 256, 256);
  document.getElementById('join-room').showModal();
}

async function joinRoom(event) {
  event.preventDefault();
  if (joining || studio.scene !== 'fired') return;
  const error = document.getElementById('join-error');
  const name = document.getElementById('clay-name').value.trim();
  if (!name) {
    error.textContent = 'Give your clay a name first.';
    return;
  }
  joining = true;
  const submit = event.currentTarget.querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const { canvas, rig } = makeClaySprite();
    activeVisitorId ||= crypto.randomUUID();
    const entry = {
      id: activeVisitorId,
      name,
      rig,
      material: studio.clay.material,
      body: pictureOf(canvas),
    };
    if (roomEndpoint()) {
      const response = await fetch(roomEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry),
      });
      if (!response.ok) {
        throw new Error(
          response.status === 429
            ? 'Give the room a few seconds and try again.'
            : 'Could not add your clay. Try again.',
        );
      }
      const { room = 1 } = await response.json();
      roomNumber = room;
    } else {
      const entries = localRoom();
      if (!entries.some((previous) => previous.id === entry.id))
        entries.push(entry);
      localStorage.setItem(LOCAL_ROOM_KEY, JSON.stringify(entries));
      roomNumber = Math.floor(entries.findIndex(previous => previous.id === entry.id) / ROOM_SIZE) + 1;
    }
    document.getElementById('join-room').close();
    showRoom();
  } catch (failure) {
    error.textContent = failure.message;
  } finally {
    joining = false;
    submit.disabled = false;
  }
}

export function setupRoom(owner) {
  studio = owner;
  const on = (id, action) => (document.getElementById(id).onclick = action);
  on('room-next', () => {
    roomNumber = (roomNumber % roomCount) + 1;
    loadRoomPage();
  });
  on('visit-room', showRoom);
  on('room-back', () => document.getElementById('living-room').close());
  on('room-enter', showJoinRoom);
  on('join-close', () => document.getElementById('join-room').close());
  on('download-clay', downloadClay);
  on('create-clay', () => {
    activeVisitorId = null;
    studio.makeAnother();
  });
  document.getElementById('living-room').addEventListener('close', closeRoom);
  document.getElementById('join-room-form').onsubmit = joinRoom;
}
