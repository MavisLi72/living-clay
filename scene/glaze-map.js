// Paints glaze dabs into a cube map wrapped around the clay's rest sphere.
// New dabs are added on top of what is there; undo or firing repaints them all.
import * as THREE from 'three';
import { dabOpacity, dabReach } from '../clay/glaze.js';

const FACE_SIZE = 768;
const BATCH = 512;

export class GlazeMap {
  #renderer;
  #target = new THREE.WebGLCubeRenderTarget(FACE_SIZE, { depthBuffer: false });
  #camera = new THREE.CubeCamera(0.05, 4, this.#target);
  #scene = new THREE.Scene();
  #geometry = new THREE.InstancedBufferGeometry();
  #painted = [];
  #palette = null;

  constructor(renderer) {
    this.#renderer = renderer;
    this.#geometry.setAttribute('position',
      new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.#geometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [name, size] of [['center', 4], ['rowA', 4], ['rowB', 3], ['tint', 3]]) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(BATCH * size), size);
      this.#geometry.setAttribute(name, attribute.setUsage(THREE.DynamicDrawUsage));
    }
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 center; attribute vec4 rowA; attribute vec3 rowB; attribute vec3 tint;
        varying vec3 vPoint; varying vec3 vCenter; varying vec3 vA; varying vec3 vB; varying vec4 vTint;
        void main() {
          vCenter = center.xyz; vA = rowA.xyz; vB = rowB; vTint = vec4(tint, rowA.w);
          vec3 side = normalize(cross(center.xyz, abs(center.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0)));
          vPoint = center.xyz + center.w * (position.x * side + position.y * cross(center.xyz, side));
          gl_Position = projectionMatrix * viewMatrix * vec4(vPoint, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vPoint; varying vec3 vCenter; varying vec3 vA; varying vec3 vB; varying vec4 vTint;
        void main() {
          vec3 away = normalize(vPoint) - vCenter;
          float edge = length(vec2(dot(vA, away), dot(vB, away)));
          if (edge > 1.0) discard;
          float alpha = vTint.a * (1.0 - smoothstep(0.62, 1.0, edge));
          gl_FragColor = vec4(vTint.rgb * alpha, alpha);
        }`,
    });
    const quads = new THREE.Mesh(this.#geometry, material);
    quads.frustumCulled = false;
    this.#scene.add(quads);
    this.#render([], true);
  }

  get texture() {
    return this.#target.texture;
  }

  sync(dabs, palette) {
    if (dabs === this.#painted && palette === this.#palette) return false;
    const done = this.#painted.length;
    const extended =
      palette === this.#palette &&
      dabs.length >= done &&
      (done === 0 || dabs[done - 1] === this.#painted[done - 1]);
    const colors = palette.map((css) => new THREE.Color().setStyle(css, THREE.LinearSRGBColorSpace));
    this.#render(extended ? dabs.slice(done) : dabs, !extended, colors);
    this.#painted = dabs;
    this.#palette = palette;
    return true;
  }

  #render(dabs, clear, colors = []) {
    const renderer = this.#renderer;
    const before = {
      autoClear: renderer.autoClear,
      alpha: renderer.getClearAlpha(),
      color: renderer.getClearColor(new THREE.Color()),
    };
    renderer.setClearColor(0x000000, 0);
    for (let start = 0; start === 0 || start < dabs.length; start += BATCH) {
      const batch = dabs.slice(start, start + BATCH);
      this.#fill(batch, colors);
      renderer.autoClear = clear && start === 0;
      if (batch.length || renderer.autoClear) this.#camera.update(renderer, this.#scene);
    }
    renderer.autoClear = before.autoClear;
    renderer.setClearColor(before.color, before.alpha);
  }

  #fill(batch, colors) {
    const { center, rowA, rowB, tint } = this.#geometry.attributes;
    batch.forEach((dab, i) => {
      center.setXYZW(i, dab[0], dab[1], dab[2], dabReach(dab));
      rowA.setXYZW(i, dab[3], dab[4], dab[5], dabOpacity(dab[10]));
      rowB.setXYZ(i, dab[6], dab[7], dab[8]);
      const { r, g, b } = colors[dab[9]];
      tint.setXYZ(i, r, g, b);
    });
    for (const attribute of [center, rowA, rowB, tint]) attribute.needsUpdate = true;
    this.#geometry.instanceCount = batch.length;
  }
}
