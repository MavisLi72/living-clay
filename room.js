const spriteSize = 256;
const LOCAL_ROOM_KEY = 'living-clay.room.v1';
let roomRequest;
let roomResumeCamera = false;
let activeVisitorId = null;
let joining = false;

function roomEndpoint() {
  return document.querySelector('meta[name="living-room-api"]').content.trim();
}

function localRoom() {
  try {
    const entries = JSON.parse(localStorage.getItem(LOCAL_ROOM_KEY));
    return Array.isArray(entries) ? entries.slice(-10) : [];
  } catch {
    return [];
  }
}

function makeClaySprite(size = spriteSize) {
  const layout = firedCharacterLayout();
  const { box, face, arms, legs, faceScale } = layout;
  const factor = 176 / Math.max(box.w, box.h, 1);
  const vector = ({ x, y }) => [
    spriteSize / 2 + (x - box.cx) * factor,
    spriteSize / 2 + (y - box.cy) * factor,
  ];
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.scale(size / spriteSize, size / spriteSize);
  ctx.translate(spriteSize / 2, spriteSize / 2);
  ctx.scale(factor, factor);
  ctx.translate(-box.cx, -box.cy);
  renderClayBody(ctx);
  const rig = {
    arms: arms.map(vector),
    legs: legs.map(vector),
    face: vector(face),
    faceScale: Math.min(1.1, Math.max(0.25, faceScale * factor)),
    unit: Math.min(1.05, Math.max(0.5, factor)),
  };
  return { canvas, rig };
}

function fillOval(ctx, x, y, rx, ry) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

function renderRoomClay(ctx, body, rig) {
  const { arms, legs, face, faceScale, unit } = rig;
  const ink = '#4b352c';
  ctx.save();
  ctx.fillStyle = ctx.strokeStyle = ink;
  ctx.lineCap = 'round';
  ctx.lineWidth = 6 * unit;
  for (const [i, [x, y]] of arms.entries()) {
    const side = i ? 1 : -1;
    const wristX = x + side * 31 * unit;
    const wristY = y + 12 * unit;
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
    const footX = x + side * 14 * unit;
    const footY = y + 24 * unit;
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
  if (!finished || potteryStage !== 'fired') return;
  const size = 1024;
  const [url, revoke] = await new Promise((resolve) => {
    const { canvas: body, rig } = makeClaySprite(size);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.scale(size / spriteSize, size / spriteSize);
    renderRoomClay(ctx, body, rig);
    canvas.toBlob(
      (blob) =>
        resolve(
          blob
            ? [URL.createObjectURL(blob), true]
            : [canvas.toDataURL(), false],
        ),
      'image/png',
    );
  });
  const link = document.createElement('a');
  link.download = 'living-clay.png';
  link.href = url;
  link.click();
  if (revoke) setTimeout(() => URL.revokeObjectURL(url), 10000);
}

function updateRoomControls() {
  document.getElementById('final-clay-actions').hidden =
    !finished || potteryStage !== 'fired';
}

function setRoomStatus(message) {
  document.getElementById('room-status').textContent = message;
}

function showRoom() {
  const dialog = document.getElementById('living-room');
  if (dialog.open) return;
  roomResumeCamera = !finished && (cameraOn || cameraStarting);
  if (cameraOn || cameraStarting) stopCamera();
  dialog.showModal();
  if (!roomEndpoint()) {
    renderRoom(localRoom(), true);
    return;
  }
  setRoomStatus('Opening the room…');
  refreshRoom();
}

function closeRoom() {
  roomRequest?.abort();
  roomRequest = null;
  if (roomResumeCamera && !finished) startCamera();
}

async function refreshRoom() {
  const controller = new AbortController();
  roomRequest = controller;
  try {
    const response = await fetch(roomEndpoint(), { signal: controller.signal });
    if (!response.ok) throw new Error('Room request failed.');
    const { residents } = await response.json();
    if (!controller.signal.aborted) renderRoom(residents.slice(-10), false);
  } catch (error) {
    if (!controller.signal.aborted)
      setRoomStatus('The room is temporarily unavailable.');
  } finally {
    if (roomRequest === controller) roomRequest = null;
  }
}

function renderRoom(entries, local) {
  const floor = document.getElementById('room-floor');
  floor.replaceChildren();
  entries.forEach((entry) => {
    const card = document.createElement('figure');
    const name = document.createElement('figcaption');
    const canvas = document.createElement('canvas');
    const body = new Image();
    card.className = 'room-clay';
    name.className = 'room-name';
    name.textContent = entry.name;
    canvas.width = canvas.height = spriteSize;
    canvas.setAttribute('aria-label', entry.name + '’s clay');
    canvas.setAttribute('role', 'img');
    card.append(name, canvas);
    floor.append(card);
    body.onload = () =>
      renderRoomClay(canvas.getContext('2d'), body, entry.rig);
    body.src = entry.body;
  });
  const count = entries.length
    ? `${entries.length} / 10 Clay friends`
    : 'The room is empty.';
  setRoomStatus(local ? count + ' · Saved in this browser' : count);
}

function showJoinRoom() {
  const form = document.getElementById('join-room-form');
  form.reset();
  document.getElementById('join-error').textContent = '';
  document.getElementById('room-consent-copy').textContent = roomEndpoint()
    ? 'I agree to share this clay and its name in the public Clay Room.'
    : 'I agree to save this clay and its name in the room on this browser.';
  document.getElementById('join-room').showModal();
}

async function joinRoom(event) {
  event.preventDefault();
  if (joining || !finished || potteryStage !== 'fired') return;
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
      material: surfaceTexture,
      body: canvas.toDataURL('image/png'),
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
    } else {
      const entries = localRoom();
      if (!entries.some((previous) => previous.id === entry.id))
        entries.push(entry);
      localStorage.setItem(LOCAL_ROOM_KEY, JSON.stringify(entries.slice(-10)));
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

function setupRoom() {
  document.getElementById('visit-room').onclick = showRoom;
  document.getElementById('room-back').onclick = () =>
    document.getElementById('living-room').close();
  document.getElementById('living-room').addEventListener('close', closeRoom);
  document.getElementById('room-enter').onclick = showJoinRoom;
  document.getElementById('join-close').onclick = () =>
    document.getElementById('join-room').close();
  document.getElementById('join-room-form').onsubmit = joinRoom;
  document.getElementById('download-clay').onclick = downloadClay;
  document.getElementById('create-clay').onclick = () => {
    activeVisitorId = null;
    restartClay();
  };
}
