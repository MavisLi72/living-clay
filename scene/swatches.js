// Photographs a small lump of every material for the shelf, using the very same
// materials as the clay. One per idle moment, compiled ahead so nothing hitches.
import * as THREE from 'three';
import { computeNormals } from '../clay/geometry.js';
import { createClayMesh, freshClay } from '../clay/mesh.js';
import { snapshot } from './snapshot.js';

const SIZE = 144;

export async function renderSwatches(stage, onSwatch) {
  const { renderer } = stage;
  const mesh = createClayMesh(20);
  const positions = freshClay(mesh);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('rest', new THREE.BufferAttribute(mesh.rest, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(computeNormals(positions, mesh.index, new Float32Array(positions.length)), 3));
  geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
  const scene = new THREE.Scene();
  scene.environment = stage.scene.environment;
  scene.environmentIntensity = 0.75;
  const light = new THREE.DirectionalLight('#fff0dc', 2.4);
  light.position.set(-3, 5, 5);
  const lump = new THREE.Mesh(geometry);
  scene.add(light, lump);
  const camera = new THREE.OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 20);
  camera.position.set(0, 1.6, 8);
  camera.lookAt(0, 0, 0);
  const wall = new THREE.Color('#b4c8bd');
  const bare = new THREE.CubeTexture();
  const plain = { uDry: 0, uSoft: 0.6, uWet: 1, uGloss: 0 };

  for (const [name, material] of Object.entries(stage.materials)) {
    lump.material = material;
    await renderer.compileAsync(scene, camera);
    await new Promise((resolve) => (window.requestIdleCallback || setTimeout)(resolve));
    const { uniforms } = stage;
    const before = Object.fromEntries(Object.keys(plain).map((key) => [key, uniforms[key].value]));
    const glaze = uniforms.uGlaze.value;
    const sway = uniforms.uSway.value.clone();
    Object.entries(plain).forEach(([key, value]) => (uniforms[key].value = value));
    uniforms.uGlaze.value = bare;
    uniforms.uSway.value.set(0, 0, 0);
    onSwatch(name, snapshot(stage, SIZE, scene, camera, material.transmission ? wall : null));
    Object.entries(before).forEach(([key, value]) => (uniforms[key].value = value));
    uniforms.uGlaze.value = glaze;
    uniforms.uSway.value.copy(sway);
    stage.render();
  }
  geometry.dispose();
}
