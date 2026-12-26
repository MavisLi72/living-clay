// Pictures of the piece alone on a clear background.
import * as THREE from 'three';
import { snapshot } from './snapshot.js';

const MARGIN = 1.12;
const BARE_MARGIN = 256 / 176;
const LIMB_WIDTH = 1.1;

// Fit a flat camera around the piece. `bare` leaves space for limbs drawn later.
function frame({ min, max }, standing, bare) {
  const low = bare ? min[1] : -standing;
  const high = bare ? max[1] : max[1] + 0.12;
  const wide = max[0] - min[0] + (bare ? 0 : LIMB_WIDTH);
  const half = (Math.max(wide, high - low) / 2) * (bare ? BARE_MARGIN : MARGIN);
  const [x, y] = [(min[0] + max[0]) / 2, (low + high) / 2];
  const camera = new THREE.OrthographicCamera(x - half, x + half, y + half, y - half, 0.1, 40);
  camera.position.set(0, 0, 15);
  return { camera, half, x, y };
}

// Pose the piece at the origin with nothing else in view. Returns the way back.
function isolate(stage, turn, bare) {
  const { scene, piece, body } = stage;
  const others = scene.children.filter((child) => child !== piece && !child.isLight);
  const extras = bare ? piece.children.filter((child) => child !== body) : [];
  const hidden = [...others, ...extras].filter((child) => child.visible);
  const before = {
    turn: piece.quaternion.clone(),
    position: piece.position.clone(),
    scale: piece.scale.x,
  };
  hidden.forEach((child) => (child.visible = false));
  piece.quaternion.copy(turn);
  piece.position.set(0, 0, 0);
  piece.scale.setScalar(1);
  return () => {
    piece.quaternion.copy(before.turn);
    piece.position.copy(before.position);
    piece.scale.setScalar(before.scale);
    hidden.forEach((child) => (child.visible = true));
    stage.measure();
  };
}

// `bare` leaves off the face and limbs, `turn` sets which way the piece faces.
// Also reports where the clay-space `marks` landed, on a 256-pixel grid.
export function takePortrait(stage, size, { bare = false, turn = stage.piece.quaternion, marks = [] } = {}) {
  const { scene, body } = stage;
  const restore = isolate(stage, turn.clone(), bare);
  try {
    const { camera, half, x, y } = frame(stage.measure(), stage.standing, bare);
    const wall = body.material.transmission ? scene.background : null;
    const canvas = snapshot(stage, size, scene, camera, wall);
    const spots = marks.map((mark) => {
      const p = stage.toWorld(mark);
      return [((p.x - x) / half + 1) * 128, ((y - p.y) / half + 1) * 128];
    });
    return { canvas, spots, pixelsPerUnit: 128 / half };
  } finally {
    restore();
    stage.render();
  }
}
