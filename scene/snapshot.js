// Turns one view of a scene into a small picture on a clear background.
import * as THREE from 'three';

const silhouette = new THREE.MeshBasicMaterial({ color: '#ffffff' });

function draw(renderer, size, scene, camera) {
  renderer.render(scene, camera);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').drawImage(renderer.domElement, 0, 0);
  return canvas;
}

// Glass and jelly need something behind them to show. Give a `wall` and the
// scene is drawn against it, then cut out along its outline.
function drawCutOut(renderer, size, scene, camera, wall) {
  scene.background = wall;
  const picture = draw(renderer, size, scene, camera);
  scene.background = null;
  scene.overrideMaterial = silhouette;
  const ctx = picture.getContext('2d');
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(draw(renderer, size, scene, camera), 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  return picture;
}

// Borrows the live renderer. The caller redraws the live view before the browser
// paints, so nothing flickers.
export function snapshot(stage, size, scene, camera, wall = null) {
  const { renderer, view } = stage;
  const ratio = renderer.getPixelRatio();
  const background = scene.background;
  renderer.setPixelRatio(1);
  renderer.setSize(size, size, false);
  try {
    scene.background = null;
    return wall ? drawCutOut(renderer, size, scene, camera, wall) : draw(renderer, size, scene, camera);
  } finally {
    scene.background = background;
    scene.overrideMaterial = null;
    renderer.setPixelRatio(ratio);
    renderer.setSize(view.width, view.height, false);
  }
}
