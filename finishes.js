const textureNames = [
  'Clay',
  'Bread',
  'Sponge',
  'Glass',
  'Wood',
  'Water',
  'Cloud',
  'Jelly',
];
const textureTiles = new Map();
let surfaceTexture = 'Clay';

function setupTextureMenu() {
  const menu = document.getElementById('texture-menu');
  for (const name of textureNames) {
    const option = document.createElement('button');
    option.type = 'button';
    option.textContent = name;
    option.onclick = () => {
      if (!canUseHistory() || surfaceTexture === name) return;
      recordEdit('texture');
      surfaceTexture = name;
      prefetchTouchSounds();
      activeEdit = null;
      syncTextureMenu();
      document.getElementById('textures').open = false;
      document.querySelector('#textures summary').focus();
    };
    menu.append(option);
  }
  syncTextureMenu();
}

function syncTextureMenu() {
  const textures = document.getElementById('textures');
  textures.hidden = !canUseHistory();
  if (textures.hidden) textures.open = false;
  for (const option of document.getElementById('texture-menu').children) {
    option.setAttribute(
      'aria-pressed',
      String(option.textContent === surfaceTexture),
    );
  }
}

function setupStudioMusic() {
  const music = document.getElementById('studio-music');
  const button = document.getElementById('music-toggle');
  music.volume = 0.38;
  const sync = () => {
    button.setAttribute('aria-pressed', String(!music.paused));
    button.textContent = music.paused ? 'Music off' : 'Music on';
  };
  music.addEventListener('play', sync);
  music.addEventListener('pause', sync);
  button.onclick = async () => {
    if (!music.paused) {
      music.pause();
      sync();
      return;
    }
    try {
      await music.play();
    } catch (error) {
      button.textContent = 'Music unavailable';
      console.warn('Could not play studio music.', error);
    }
  };
}

function textureTile(name) {
  if (textureTiles.has(name)) return textureTiles.get(name);
  const tile = document.createElement('canvas');
  const size = 256;
  tile.width = tile.height = size;
  const ctx = tile.getContext('2d');
  let seed = 29;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function ellipse(x, y, rx, ry, angle, color) {
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  if (name === 'Bread' || name === 'Sponge') {
    const sponge = name === 'Sponge';
    for (let i = 0; i < (sponge ? 270 : 480); i++) {
      const x = next() * size;
      const y = next() * size;
      const radius = sponge
        ? 1.5 + next() ** 2 * 5.5
        : 0.65 + next() ** 3 * 4.6;
      const aspect = 0.6 + next() * 0.4;
      const angle = next() * Math.PI;
      ellipse(
        x + 0.7,
        y + 1.3,
        radius + 0.4,
        radius * aspect,
        angle,
        '#ffe4aaa8',
      );
      ellipse(
        x,
        y,
        radius,
        radius * aspect,
        angle,
        sponge ? '#61431476' : '#6a381875',
      );
    }
  } else if (name === 'Wood') {
    for (let y = -10; y < size + 10; y += 5) {
      const bend = next() * 16;
      ctx.strokeStyle = next() > 0.48 ? '#4c2d236f' : '#f7d29c82';
      ctx.lineWidth = next() * 1.65 + 0.4;
      ctx.beginPath();
      ctx.moveTo(-5, y);
      ctx.bezierCurveTo(60, y + bend, 117, y - bend * 1.5, 172, y + bend * 0.5);
      ctx.quadraticCurveTo(215, y - bend * 0.6, 261, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#65402c80';
    for (let offset = 0; offset < 5; offset++) {
      ctx.beginPath();
      ctx.ellipse(
        157,
        111,
        8 + 4 * offset,
        3 + 2 * offset,
        -0.18,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
    }
  } else if (name === 'Glass') {
    for (let i = 0; i < 32; i++) {
      const x = next() * size;
      const y = next() * size;
      const radius = 0.6 + next() ** 3 * 3;
      ctx.strokeStyle = '#e5fbffd2';
      ctx.lineWidth = 0.7;
      ctx.beginPath();
      ctx.arc(x, y, radius, Math.PI * 0.8, Math.PI * 1.6);
      ctx.stroke();
    }
  }
  textureTiles.set(name, tile);
  return tile;
}

function drawClayTexture(ctx, box, name) {
  if (name === 'Clay') return;
  if (name === 'Jelly') {
    drawJellyTexture(ctx, box);
    return;
  }
  const tints = {
    Bread: '#d075274f',
    Sponge: '#f5c24667',
    Glass: '#87cddc4a',
    Wood: '#935e394d',
  };
  ctx.save();
  ctx.clip();
  ctx.fillStyle = tints[name];
  ctx.fillRect(box.minX, box.minY, box.w, box.h);
  ctx.fillStyle = ctx.createPattern(textureTile(name), 'repeat');
  ctx.fillRect(box.minX, box.minY, box.w, box.h);

  if (name === 'Glass') {
    const shine = ctx.createLinearGradient(
      box.minX,
      box.minY,
      box.maxX,
      box.maxY,
    );
    shine.addColorStop(0, '#f4ffff00');
    shine.addColorStop(0.19, '#f4ffff00');
    shine.addColorStop(0.26, '#f4ffffa5');
    shine.addColorStop(0.33, '#f4ffff00');
    shine.addColorStop(0.46, '#f4ffff34');
    shine.addColorStop(0.48, '#f4ffff00');
    shine.addColorStop(0.78, '#d2feff0a');
    shine.addColorStop(1, '#d2feff70');
    ctx.fillStyle = shine;
    ctx.fillRect(box.minX, box.minY, box.w, box.h);
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#e6fcff9c';
    ctx.stroke();
  } else if (name === 'Bread') {
    ctx.lineWidth = 12;
    ctx.strokeStyle = '#8f431f42';
    ctx.stroke();
  }
  ctx.restore();
}

function drawJellyTexture(ctx, box) {
  const size = Math.max(box.w, box.h, 1);
  const tint = ctx.createRadialGradient(
    box.cx - box.w * 0.2,
    box.cy - box.h * 0.24,
    0,
    box.cx,
    box.cy + box.h * 0.1,
    size * 0.71,
  );
  tint.addColorStop(0, '#ffe1ea');
  tint.addColorStop(0.31, '#ff9bcae8');
  tint.addColorStop(0.7, '#f257aece');
  tint.addColorStop(1, '#ae267bdf');
  ctx.save();
  ctx.clip();
  ctx.fillStyle = tint;
  ctx.fillRect(box.minX, box.minY, box.w, box.h);
  ctx.lineWidth = Math.max(3, size * 0.042);
  ctx.strokeStyle = '#fff0edd0';
  ctx.stroke();

  const glow = ctx.createLinearGradient(box.cx, box.minY, box.cx, box.maxY);
  glow.addColorStop(0, '#ffffff64');
  glow.addColorStop(0.47, '#ffffff00');
  glow.addColorStop(0.83, '#a7236600');
  glow.addColorStop(1, '#8f17534e');
  ctx.fillStyle = glow;
  ctx.fillRect(box.minX, box.minY, box.w, box.h);
  const small = Math.min(box.w, box.h);
  if (small > 1) {
    for (const [x, y, radius] of [
      [0.32, 0.32, 0.035],
      [0.67, 0.68, 0.025],
      [0.74, 0.56, 0.017],
      [0.42, 0.73, 0.015],
      [0.57, 0.58, 0.023],
    ]) {
      const cx = box.minX + x * box.w;
      const cy = box.minY + y * box.h;
      const r = radius * small;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = '#fff4ff93';
      ctx.lineWidth = Math.max(0.65, r * 0.24);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = Math.max(2, small * 0.025);
    ctx.strokeStyle = '#fffafaef';
    ctx.beginPath();
    ctx.moveTo(box.minX + box.w * 0.29, box.minY + box.h * 0.23);
    ctx.quadraticCurveTo(
      box.minX + box.w * 0.36,
      box.minY + box.h * 0.16,
      box.minX + box.w * 0.47,
      box.minY + box.h * 0.14,
    );
    ctx.stroke();
  }
  ctx.restore();
}

const referenceSurfaces = {
  Cloud: new Image(),
  Water: new Image(),
};
referenceSurfaces.Cloud.src = 'cloud-surface.png';
referenceSurfaces.Water.src = 'water-surface.png';

function drawReferenceSurface(ctx, box, name) {
  const image = referenceSurfaces[name];
  const isCloud = name === 'Cloud';
  ctx.save();
  ctx.clip();
  ctx.fillStyle = isCloud ? '#fffefa' : '#67c6dc';
  ctx.fillRect(box.minX, box.minY, box.w, box.h);
  if (image.complete && image.naturalWidth) {
    const zoom =
      Math.max(box.w / image.naturalWidth, box.h / image.naturalHeight) *
      (isCloud ? 1.03 : 1.12);
    const w = image.naturalWidth * zoom;
    const h = image.naturalHeight * zoom;
    const drift = isCloud || calmMotion.matches ? 0 : Math.sin(millis() / 1250);
    ctx.globalAlpha = isCloud ? 0.86 : 0.98;
    ctx.filter = isCloud ? 'brightness(1.18) saturate(.58)' : 'saturate(1.17)';
    ctx.drawImage(
      image,
      box.cx - w / 2 + drift * box.w * 0.035,
      box.cy - h / 2,
      w,
      h,
    );
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
  }
  if (isCloud) {
    const light = ctx.createLinearGradient(box.cx, box.minY, box.cx, box.maxY);
    light.addColorStop(0, '#ffffff51');
    light.addColorStop(0.58, '#ffffff11');
    light.addColorStop(1, '#a6b7cf25');
    ctx.fillStyle = light;
    ctx.fillRect(box.minX, box.minY, box.w, box.h);
  }
  ctx.restore();
}
