// Owns the WebGL view: the clay mesh, its turn and position, the framing camera,
// and the conversions between screen pixels and clay space.
import * as THREE from 'three';
import { centroid, computeNormals, extents } from '../clay/geometry.js';
import { createClayMaterials } from './clay-material.js';
import { GlazeMap } from './glaze-map.js';
import { takePortrait } from './portrait.js';
import { Quality } from './quality.js';
import { Share } from './share.js';
import { createBackdrop, createEnvironment, createLights, createWheel, WHEEL_RADIUS } from './studio-set.js';

const FIELD_OF_VIEW = 26;
const damp = (from, to, rate, seconds) => from + (to - from) * (1 - Math.exp(-rate * seconds));

export class Stage {
  constructor(canvas, mesh) {
    this.mesh = mesh;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    this.scene = new THREE.Scene();
    this.scene.background = createBackdrop();
    this.scene.environment = createEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.62;
    this.scene.add(...createLights());
    this.camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 60);

    this.glaze = new GlazeMap(this.renderer);
    const { uniforms, materials } = createClayMaterials(this.glaze.texture);
    this.uniforms = uniforms;
    this.materials = materials;

    this.geometry = new THREE.BufferGeometry();
    this.normals = new Float32Array(mesh.rest.length);
    const attribute = (array) => new THREE.BufferAttribute(array, 3);
    this.geometry.setAttribute('position', attribute(new Float32Array(mesh.rest)).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', attribute(this.normals).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('rest', attribute(mesh.rest));
    this.geometry.setIndex(new THREE.BufferAttribute(mesh.index, 1));
    this.body = new THREE.Mesh(this.geometry, materials.Clay);
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.frustumCulled = false;
    this.piece = new THREE.Group();
    this.piece.add(this.body);

    const { wheel, spinning, contact } = createWheel();
    this.wheel = wheel;
    this.contact = contact;
    this.spinning = spinning;
    this.scene.add(this.piece, wheel);

    this.spin = new THREE.Vector2();
    this.sway = { offset: new THREE.Vector3(), speed: new THREE.Vector3() };
    this.view = { width: 1, height: 1, side: 0, shiftY: 0 };
    this.framing = { scale: 0, target: 0 };
    this.home = new THREE.Vector3();
    this.standing = 0;
    this.need = null;
    this.holdFraming = false;
    this.share = new Share();
  }

  setShape(positions) {
    if (positions === this.positions) return;
    this.positions = positions;
    this.geometry.attributes.position.array.set(positions);
    computeNormals(positions, this.mesh.index, this.normals);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.normal.needsUpdate = true;
    this.measure();
  }

  // The shape's box as the viewer sees it.
  measure() {
    const inverse = this.piece.quaternion.clone().invert();
    const axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((axis) =>
      new THREE.Vector3(...axis).applyQuaternion(inverse).toArray());
    this.box = extents(this.positions, axes);
    this.placeContact(axes);
    return this.box;
  }

  // Size the contact shadow to the part of the clay that is close to the wheel.
  placeContact(axes) {
    const floor = this.box.min[1] + 0.22;
    let [left, right, back, front] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < this.positions.length; i += 9) {
      const along = (axis) =>
        this.positions[i] * axis[0] + this.positions[i + 1] * axis[1] + this.positions[i + 2] * axis[2];
      if (along(axes[1]) > floor) continue;
      const [x, z] = [along(axes[0]), along(axes[2])];
      if (x < left) left = x;
      if (x > right) right = x;
      if (z < back) back = z;
      if (z > front) front = z;
    }
    if (right < left) return;
    this.contact.position.x = (left + right) / 2;
    this.contact.position.z = (back + front) / 2;
    this.contact.scale.set((right - left) * 0.62 + 0.08, (front - back) * 0.62 + 0.08, 1);
  }

  setMaterial(name) {
    this.body.material = this.materials[name];
  }

  // Turn about the viewer's own axes, so a drag always goes where it points.
  turn(yaw, pitch, roll = 0) {
    const quaternion = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, roll, 'YXZ'));
    this.piece.quaternion.premultiply(quaternion).normalize();
    this.spinning.rotation.y += yaw;
    this.measure();
  }

  push(x, y, z = 0) {
    this.sway.speed.add(new THREE.Vector3(x, y, z));
  }

  resize(width, height, { side = 40, shiftY = 0 } = {}) {
    this.view = { width, height, side, shiftY };
    this.quality = new Quality(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setPixelRatio(this.quality.ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
  }

  // Fit the piece, or whatever `need` asks for, into the part of the window that
  // is free of controls. Measured in world units per pixel.
  frameCamera(seconds, snap = false) {
    const { width, height, side, shiftY } = this.view;
    const { min, max } = this.box;
    const { halfWidth, halfHeight } = this.need || {
      halfWidth: Math.max(1.1, -min[0], max[0]) + (this.standing ? 0.42 : 0),
      halfHeight: (this.standing ? Math.max(this.standing, max[1]) - 0.1 : Math.max(0.95, max[1] - 0.05, -min[1] - 0.15)) + 0.42,
    };
    // Hands on the clay are measured in this scale, so it waits for them.
    if (this.holdFraming && this.framing.scale) this.framing.target = this.framing.scale;
    else this.framing.target = Math.max(halfHeight / (height * 0.345), halfWidth / (width / 2 - side));
    this.framing.scale = snap ? this.framing.target : damp(this.framing.scale || this.framing.target, this.framing.target, 3.2, seconds);
    const distance = (height * this.framing.scale) / 2 / Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
    this.camera.position.set(0, distance * 0.13, distance);
    this.camera.lookAt(0, -0.08, 0);
    this.camera.setViewOffset(width, height, 0, shiftY, width, height);
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }

  // Rest the wheel just under the clay, or under its feet once it has them.
  settle(seconds, snap = false) {
    const { position } = this.wheel;
    const target = this.home.y + Math.min(-0.55, this.box.min[1] + 0.012, -this.standing || 0);
    position.y = snap ? target : damp(position.y, target, 14, seconds);
    position.x = snap ? this.home.x : damp(position.x, this.home.x, 7, seconds);
    const away = this.piece.position.distanceTo(this.home) + (1 - this.piece.scale.x);
    this.contact.material.opacity = Math.max(0, 1 - away * 3) * (this.standing ? 0.45 : 1);
  }

  animate(seconds, time) {
    const step = Math.min(seconds, 1 / 30);
    this.uniforms.uTime.value = time / 1000;
    if (this.spin.lengthSq() > 1e-6) {
      this.turn(this.spin.x * step, this.spin.y * step);
      this.spin.multiplyScalar(Math.exp(-3.4 * step));
    }
    const { offset, speed } = this.sway;
    speed.addScaledVector(offset, -190 * step).multiplyScalar(Math.exp(-5.5 * step));
    offset.addScaledVector(speed, step).clampLength(0, 0.32);
    const inverse = this.piece.quaternion.clone().invert();
    this.uniforms.uUp.value.set(0, 1, 0).applyQuaternion(inverse);
    this.uniforms.uSway.value.copy(offset).multiplyScalar(this.body.material.userData.sway).applyQuaternion(inverse);
    this.settle(step);
    this.frameCamera(step);
  }

  get moving() {
    return (
      this.spin.lengthSq() > 1e-6 ||
      this.sway.speed.lengthSq() > 1e-5 ||
      Math.abs(this.framing.scale / this.framing.target - 1) > 0.001 ||
      Math.abs(this.wheel.position.x - this.home.x) > 0.001 ||
      this.body.material === this.materials.Water
    );
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  // Resizing wipes the canvas, so call this before drawing a frame, not after.
  // `elapsed` is null when there was no frame before this one to time. False
  // means this frame can be left out.
  adapt(elapsed, { sharing }) {
    const full = sharing || elapsed === null ? this.quality.ratio : this.quality.next(elapsed);
    const ratio = sharing ? this.share.ratio(full, this.view) : full;
    // What is seen through water, glass, and jelly is drawn separately.
    this.renderer.transmissionResolutionScale = sharing ? 0.5 : 1;
    if (ratio === this.renderer.getPixelRatio()) return !sharing || !this.share.skip();
    this.renderer.setPixelRatio(ratio);
    return true;
  }

  // A screen point as a ray, in world space or in the clay's own space.
  worldRay(x, y) {
    const { width, height } = this.view;
    const caster = new THREE.Raycaster();
    caster.setFromCamera(new THREE.Vector2((x / width) * 2 - 1, 1 - (y / height) * 2), this.camera);
    return caster.ray;
  }

  // Only the spinning disc and studs are handles, never the base or shadow.
  onWheel(x, y) {
    this.spinning.updateWorldMatrix(true, true);
    const caster = new THREE.Raycaster();
    caster.ray.copy(this.worldRay(x, y));
    return caster.intersectObject(this.spinning, true).length > 0;
  }

  wheelPoint(across) {
    const front = Math.sqrt(1 - across * across);
    const radius = WHEEL_RADIUS - 0.08;
    return this.toScreen(this.wheel.localToWorld(new THREE.Vector3(across * radius, 0, front * radius)));
  }

  clayRay(x, y) {
    this.piece.updateMatrixWorld();
    const ray = this.worldRay(x, y).applyMatrix4(this.piece.matrixWorld.clone().invert());
    return { origin: ray.origin.toArray(), direction: ray.direction.clone().normalize().toArray() };
  }

  // Screen movement as world movement, at the depth of a clay-space point.
  worldMovement(dx, dy, point = [0, 0, 0]) {
    const depth = this.toWorld(point).applyMatrix4(this.camera.matrixWorldInverse).z;
    const units = (-2 * depth * Math.tan((FIELD_OF_VIEW * Math.PI) / 360)) / this.view.height;
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
    return right.multiplyScalar(dx * units).addScaledVector(up, -dy * units);
  }

  toClay(worldVector) {
    return worldVector.clone().applyQuaternion(this.piece.quaternion.clone().invert()).toArray();
  }

  // The same three numbers, as seen by the viewer instead of by the clay.
  toView(clayVector) {
    return new THREE.Vector3(...clayVector).applyQuaternion(this.piece.quaternion).toArray();
  }

  vector(numbers) {
    return new THREE.Vector3(...numbers);
  }

  clayPoint(worldPoint) {
    this.piece.updateMatrixWorld();
    return this.piece.worldToLocal(new THREE.Vector3(...worldPoint)).toArray();
  }

  // The middle of the clay as it stands in the room.
  middle() {
    return this.toWorld(centroid(this.positions)).toArray();
  }

  // The point under a pixel, at the depth of the middle of the clay.
  onPlane(x, y) {
    const { origin, direction } = this.worldRay(x, y);
    const depth = this.middle()[2];
    return origin.addScaledVector(direction, (depth - origin.z) / direction.z).toArray();
  }

  normalsOf(positions) {
    this.setShape(positions);
    return this.normals;
  }

  toWorld(point) {
    this.piece.updateMatrixWorld();
    return new THREE.Vector3(...point).applyMatrix4(this.piece.matrixWorld);
  }

  toScreen(world) {
    const { width, height } = this.view;
    const p = world.clone().project(this.camera);
    return { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
  }

  get unitsPerPixel() {
    return this.framing.scale;
  }

  // Where the clay sits on screen, for placing speech and guides.
  screenBox() {
    const { min, max } = this.box;
    const { x, y, z } = this.piece.position;
    const scale = this.piece.scale.x;
    const place = (px, py) => this.toScreen(new THREE.Vector3(x + px * scale, y + py * scale, z));
    const [low, high] = [place(min[0], min[1]), place(max[0], max[1])];
    return { left: low.x, right: high.x, top: high.y, bottom: low.y, x: (low.x + high.x) / 2, y: (low.y + high.y) / 2 };
  }

  // Room on screen that surely holds all of the clay, however near its tips are.
  screenBounds() {
    const { min, max } = this.box;
    const { x, y, z } = this.piece.position;
    const scale = this.piece.scale.x;
    const corners = [min, max].flatMap(([px]) => [min, max].flatMap(([, py]) => [min, max].map(([, , pz]) =>
      this.toScreen(new THREE.Vector3(x + px * scale, y + py * scale, z + pz * scale)))));
    const [xs, ys] = [corners.map((corner) => corner.x), corners.map((corner) => corner.y)];
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  // The piece alone, for the room, the join card, and downloads.
  portrait(size, options) {
    return takePortrait(this, size, options);
  }
}
