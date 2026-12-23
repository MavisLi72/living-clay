// Clays finished before the studio was 3D were flat outlines, 110 px in radius.
// Inflate one into a full shape so nobody loses the piece they saved.
import { raycast } from './geometry.js';
import { BRUSH_RADIUS, DAB_SPACING, MAX_DABS, makeDab } from './glaze.js';

const OUTLINE_POINTS = 100;
const UNIT = 112;

export function readOutline(text) {
  try {
    const saved = JSON.parse(text);
    const valid =
      saved &&
      Number.isFinite(saved.interaction) &&
      Array.isArray(saved.points) &&
      saved.points.length === OUTLINE_POINTS &&
      saved.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite));
    return valid ? saved : null;
  } catch {
    return null;
  }
}

export function clayFromOutline(outline, mesh) {
  const flat = outline.points.map(([x, y]) => [x / UNIT, -y / UNIT]);
  const center = flat.reduce(([x, y], p) => [x + p[0] / flat.length, y + p[1] / flat.length], [0, 0]);
  const shape = flat.map(([x, y]) => [x - center[0], y - center[1]]);
  const radii = shape.map((p) => Math.hypot(...p));
  const depth = Math.max(0.45, Math.min(1.2, radii.reduce((sum, r) => sum + r) / radii.length));

  const positions = new Float32Array(mesh.rest.length);
  for (let i = 0; i < positions.length; i += 3) {
    const [x, y, z] = mesh.rest.subarray(i, i + 3);
    const reach = edgeDistance(shape, Math.atan2(y, x));
    positions[i] = x * reach;
    positions[i + 1] = y * reach;
    positions[i + 2] = z * depth;
  }
  return {
    positions,
    kneading: outline.interaction,
    dryness: Number.isFinite(outline.moistureLoss) ? outline.moistureLoss : 0,
    // Only finished pieces were kept, so one without a stage was finished too.
    stage: (outline.potteryStage ?? 'fired') === 'fired' ? 'fired' : 'shape',
    material: outline.surfaceTexture,
    dabs: dabsFromStrokes(outline.glazeStrokes, center, positions, mesh),
    turn: [0, 0, 0, 1],
    firedColors: outline.firedColors || null,
  };
}

// Farthest crossing of the outline along an angle.
function edgeDistance(shape, angle) {
  const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
  let reach = 0;
  for (let i = 0; i < shape.length; i++) {
    const [ax, ay] = shape[i];
    const [bx, by] = shape[(i + 1) % shape.length];
    const [sx, sy] = [bx - ax, by - ay];
    const determinant = dx * sy - dy * sx;
    if (Math.abs(determinant) < 1e-9) continue;
    const along = (ax * sy - ay * sx) / determinant;
    const across = (ax * dy - ay * dx) / determinant;
    if (along > reach && across >= 0 && across <= 1) reach = along;
  }
  return reach || 0.2;
}

function dabsFromStrokes(strokes, center, positions, mesh) {
  const dabs = [];
  for (const stroke of Array.isArray(strokes) ? strokes : []) {
    if (!Array.isArray(stroke) || !stroke.slice(0, 5).every(Number.isFinite)) continue;
    const [ax, ay, bx, by, color, , intensity = 100] = stroke;
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (UNIT * BRUSH_RADIUS * DAB_SPACING)));
    for (let step = 1; step <= steps && dabs.length < MAX_DABS; step++) {
      const x = (ax + ((bx - ax) * step) / steps) / UNIT - center[0];
      const y = -(ay + ((by - ay) * step) / steps) / UNIT - center[1];
      const hit = raycast(positions, mesh.index, [x, y, 5], [0, 0, -1]);
      if (hit) dabs.push(makeDab(mesh, positions, hit, { color, intensity }));
    }
  }
  return dabs;
}
