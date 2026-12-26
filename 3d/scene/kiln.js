// A small brick kiln with an arched mouth. The fire is light, not a picture.
import * as THREE from 'three';

const WIDTH = 1.9;
const HEIGHT = 2.05;
const DEPTH = 1.7;
const WALL = 0.3;

function arch(width, height, y = 0) {
  const r = width / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-r, y);
  shape.lineTo(-r, y + height - r);
  shape.absarc(0, y + height - r, r, Math.PI, 0, true);
  shape.lineTo(r, y);
  shape.closePath();
  return shape;
}

function brickTextures() {
  const size = 512;
  const [color, bump] = ['color', 'bump'].map(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    return canvas.getContext('2d');
  });
  color.fillStyle = '#c9b49a';
  bump.fillStyle = '#000';
  color.fillRect(0, 0, size, size);
  bump.fillRect(0, 0, size, size);
  const rows = 8;
  const height = size / rows;
  const width = size / 4;
  for (let row = 0; row < rows; row++) {
    for (let col = -1; col < 5; col++) {
      const x = col * width + (row % 2 ? width / 2 : 0);
      const tone = Math.sin((((col + 4) % 4) + row * 5.3) * 12.9898) * 0.5 + 0.5;
      color.fillStyle = `hsl(${13 + tone * 8}, ${40 + tone * 10}%, ${43 + tone * 13}%)`;
      bump.fillStyle = `hsl(0, 0%, ${70 + tone * 22}%)`;
      for (const ctx of [color, bump]) {
        ctx.beginPath();
        ctx.roundRect(x + 4, row * height + 4, width - 8, height - 8, 7);
        ctx.fill();
      }
    }
  }
  for (let i = 0; i < 9000; i++) {
    const [x, y, r] = [Math.random() * size, Math.random() * size, Math.random() * 1.5];
    color.fillStyle = Math.random() > 0.5 ? '#ffffff14' : '#2a100818';
    color.fillRect(x, y, r * 2, r * 2);
    bump.fillStyle = '#00000030';
    bump.fillRect(x, y, r, r);
  }
  return [color, bump].map(({ canvas }, i) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.repeat.set(0.78, 0.78);
    texture.anisotropy = 8;
    if (!i) texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  });
}

export class Kiln {
  constructor() {
    this.group = new THREE.Group();
    this.group.userData.prop = true;
    this.group.visible = false;
    const [map, bumpMap] = brickTextures();
    const brick = new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 2.2, roughness: 0.9 });
    const shell = arch(WIDTH, HEIGHT);
    shell.holes.push(arch(WIDTH - WALL * 2, HEIGHT - WALL * 1.9, 0.26));
    const walls = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shell, { depth: DEPTH, bevelSize: 0.035, bevelThickness: 0.035, bevelSegments: 4, curveSegments: 48 }),
      brick,
    );
    walls.position.z = -DEPTH / 2;

    this.soot = new THREE.MeshStandardMaterial({ color: '#3a2620', roughness: 1, emissive: '#ff3c06', emissiveIntensity: 0, side: THREE.DoubleSide });
    const back = new THREE.Mesh(new THREE.ShapeGeometry(arch(WIDTH - 0.1, HEIGHT - 0.1), 48), this.soot);
    back.position.z = -DEPTH / 2 + 0.03;

    const inside = arch(WIDTH - WALL * 2 - 0.012, HEIGHT - WALL * 1.9 - 0.006, 0.267);
    const lining = new THREE.Mesh(
      new THREE.ExtrudeGeometry(inside, { depth: DEPTH - 0.03, bevelEnabled: false, curveSegments: 48 }),
      [new THREE.MeshBasicMaterial({ visible: false }), this.soot],
    );
    lining.position.z = -DEPTH / 2 + 0.06;

    const stone = new THREE.MeshStandardMaterial({ color: '#8b8d80', roughness: 0.9 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(WIDTH + 0.4, 0.2, DEPTH + 0.4), stone);
    base.position.y = -0.1;
    const chimney = new THREE.Mesh(
      new THREE.LatheGeometry([[0.17, 0], [0.15, 0.5], [0.2, 0.54], [0.2, 0.64], [0.12, 0.64], [0.12, 0.2]].map(([x, y]) => new THREE.Vector2(x, y)), 40),
      new THREE.MeshPhysicalMaterial({ color: '#2f5d54', roughness: 0.35, clearcoat: 0.7, side: THREE.DoubleSide }),
    );
    chimney.position.set(0.42, HEIGHT - 0.14, -0.25);
    for (const mesh of [walls, base, chimney]) mesh.castShadow = mesh.receiveShadow = true;
    back.receiveShadow = true;

    this.fire = new THREE.PointLight('#ff8a3c', 0, 7, 1.6);
    this.fire.position.set(0, 0.65, 0.25);
    this.flames = this.#makeFlames();
    this.smoke = this.#makeSmoke();
    this.group.add(walls, lining, back, base, chimney, this.fire, this.flames, this.smoke);
    this.heat = 0;
  }

  // The middle of the mouth, where the clay is headed.
  get mouth() {
    return this.group.localToWorld(new THREE.Vector3(0, 0.92, 0.35));
  }

  #makeFlames() {
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uHeat: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: /* glsl */ `
        varying vec2 vUv; uniform float uTime; uniform float uHeat;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
        float wave(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + 1.0), f.x), f.y);
        }
        void main() {
          vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y);
          float n = wave(vec2(p.x * 3.0, p.y * 3.4 - uTime * 3.6)) * 0.6 + wave(vec2(p.x * 7.0, p.y * 6.5 - uTime * 6.2)) * 0.4;
          float tongue = 1.0 - smoothstep(0.0, 0.62, p.y * 1.05 + abs(p.x) * 0.5 - n * 0.55);
          float core = smoothstep(0.35, 1.0, tongue);
          vec3 color = mix(vec3(1.0, 0.22, 0.03), vec3(1.0, 0.8, 0.36), core);
          gl_FragColor = vec4(color * tongue * uHeat * 1.5, tongue * uHeat);
        }`,
    });
    const flames = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH - WALL * 2, HEIGHT - WALL * 2.2), material);
    flames.position.set(0, 0.26 + (HEIGHT - WALL * 2.2) / 2, 0.35);
    return flames;
  }

  #makeSmoke() {
    const smoke = new THREE.Group();
    const geometry = new THREE.SphereGeometry(0.13, 20, 14);
    for (let i = 0; i < 5; i++) {
      const puff = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: '#eef1ea', transparent: true, opacity: 0, roughness: 1, depthWrite: false }));
      smoke.add(puff);
    }
    smoke.position.set(0.42, HEIGHT + 0.5, -0.25);
    return smoke;
  }

  animate(seconds, time, firing) {
    if (!this.group.visible) return;
    this.heat += ((firing ? 1 : 0.16) - this.heat) * (1 - Math.exp(-4 * seconds));
    const t = time / 1000;
    const flicker = 0.86 + 0.09 * Math.sin(t * 17) + 0.07 * Math.sin(t * 29 + 1.3);
    this.fire.intensity = 15 * this.heat * flicker;
    this.soot.emissiveIntensity = 0.42 * this.heat * flicker;
    this.flames.material.uniforms.uTime.value = t;
    this.flames.material.uniforms.uHeat.value = Math.max(0, this.heat - 0.12);
    this.smoke.children.forEach((puff, i) => {
      const rise = (t * 0.42 + i / 5) % 1;
      puff.position.set(Math.sin(rise * 5 + i) * 0.1, rise * 1.1, 0);
      puff.scale.setScalar(0.6 + rise * 1.7);
      puff.material.opacity = firing ? 0.42 * Math.sin(rise * Math.PI) : 0;
    });
  }
}
