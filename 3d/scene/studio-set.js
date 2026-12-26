// The room around the clay: backdrop, window light, and the banding wheel.
import * as THREE from 'three';

export const WHEEL_RADIUS = 1.5;

export function createBackdrop() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const wall = ctx.createLinearGradient(0, 0, 0, size);
  wall.addColorStop(0, '#93ada3');
  wall.addColorStop(0.55, '#b4c8bd');
  wall.addColorStop(0.72, '#bccdc1');
  wall.addColorStop(1, '#9db3a6');
  ctx.fillStyle = wall;
  ctx.fillRect(0, 0, size, size);
  const glow = ctx.createRadialGradient(size * 0.4, size * 0.36, 0, size * 0.4, size * 0.36, size * 0.62);
  glow.addColorStop(0, '#e6eee199');
  glow.addColorStop(1, '#e6eee100');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  // A little grain keeps the soft gradient from banding.
  const pixels = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (Math.random() - 0.5) * 3;
    for (let c = 0; c < 3; c++) pixels.data[i + c] += grain;
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Reflections come from a tall window on the left, a soft fill, and a skylight.
export function createEnvironment(renderer) {
  const scene = new THREE.Scene();
  const panel = (color, intensity, width, height, position) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, height),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }),
    );
    mesh.position.set(...position);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
  };
  scene.background = new THREE.Color('#71857b').multiplyScalar(0.75);
  for (const [x, y] of [[-1.05, 1.3], [1.05, 1.3], [-1.05, -1.3], [1.05, -1.3]])
    panel('#fff3df', 13, 1.8, 2.3, [-6, 3.2 + y, 3.4 + x]);
  panel('#dfeaf5', 2.4, 5, 7, [7, 1.5, 1]);
  panel('#ffffff', 4.5, 6, 3, [0, 7.5, 1.5]);
  panel('#ffe2c2', 1.6, 9, 2.5, [0, 2, -8]);
  panel('#c9b79f', 0.55, 14, 14, [0, -5, 0]);
  const generator = new THREE.PMREMGenerator(renderer);
  const { texture } = generator.fromScene(scene, 0.012);
  generator.dispose();
  return texture;
}

export function createLights() {
  const window = new THREE.DirectionalLight('#fff0dc', 2.5);
  window.position.set(-4.2, 6.2, 5);
  window.castShadow = true;
  window.shadow.mapSize.set(2048, 2048);
  window.shadow.radius = 7;
  window.shadow.blurSamples = 16;
  window.shadow.bias = -0.0004;
  window.shadow.normalBias = 0.03;
  Object.assign(window.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 20 });
  const rim = new THREE.DirectionalLight('#d8ecff', 0.9);
  rim.position.set(5, 3, -4);
  return [window, rim];
}

export function createWheel() {
  const wheel = new THREE.Group();
  const spinning = new THREE.Group();
  const r = WHEEL_RADIUS;
  const profile = [[0, 0]];
  for (let ring = 0.3; ring < r - 0.12; ring += 0.2)
    profile.push([ring, 0], [ring + 0.012, -0.011], [ring + 0.028, -0.011], [ring + 0.04, 0]);
  profile.push([r - 0.035, 0], [r - 0.01, -0.01], [r, -0.035], [r, -0.095], [r - 0.012, -0.12], [r - 0.04, -0.13], [0.3, -0.16]);
  const iron = new THREE.MeshPhysicalMaterial({ color: '#d3d2c6', roughness: 0.62, clearcoat: 0.15, clearcoatRoughness: 0.5 });
  const disc = new THREE.Mesh(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)).reverse(), 128), iron);
  // Glazed studs on the rim show which way the wheel has turned.
  const stud = new THREE.MeshPhysicalMaterial({ color: '#2f5d54', roughness: 0.25, clearcoat: 1 });
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const dot = new THREE.Mesh(new THREE.SphereGeometry(i ? 0.022 : 0.045, 20, 12), stud);
    dot.position.set(Math.sin(angle) * (r - 0.08), 0, Math.cos(angle) * (r - 0.08));
    dot.scale.y = 0.5;
    spinning.add(dot);
  }
  spinning.add(disc);
  const stem = new THREE.Mesh(
    new THREE.LatheGeometry([[0.62, -0.62], [0.6, -0.57], [0.34, -0.5], [0.24, -0.4], [0.24, -0.15]].map(([x, y]) => new THREE.Vector2(x, y)), 64),
    new THREE.MeshPhysicalMaterial({ color: '#2f5d54', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
  );
  for (const mesh of [disc, stem]) mesh.castShadow = mesh.receiveShadow = true;
  const table = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ color: '#20382f', opacity: 0.34 }));
  table.rotation.x = -Math.PI / 2;
  table.position.y = -0.62;
  table.receiveShadow = true;
  const contact = createContactShadow();
  wheel.add(spinning, stem, table, contact);
  return { wheel, spinning, contact };
}

// The dark, soft line where the clay meets the wheel.
function createContactShadow() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const fade = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  fade.addColorStop(0, '#2a1c12e6');
  fade.addColorStop(0.45, '#2a1c1299');
  fade.addColorStop(1, '#2a1c1200');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, size, size);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(2, 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.004;
  return shadow;
}
