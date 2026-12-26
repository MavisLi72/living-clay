// Keeps the finished piece in this browser. Positions are packed as 16-bit
// numbers: about 100 KB instead of the megabyte plain JSON would take.
import { MAX_DABS, glazeCSS, glazeColors, validDab } from './glaze.js';
import { clayFromOutline, readOutline } from './legacy.js';

export const SAVED_CLAY_KEY = 'living-clay.finished.v2';
export const OUTLINE_CLAY_KEY = 'living-clay.finished.v1';
const RANGE = 5;

export function packPositions(positions) {
  const packed = Int16Array.from(positions, (n) =>
    Math.round((Math.max(-RANGE, Math.min(RANGE, n)) / RANGE) * 32767),
  );
  const bytes = new Uint8Array(packed.buffer);
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192)
    text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function unpackPositions(text, count) {
  if (typeof text !== 'string') return null;
  try {
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    if (bytes.length !== count * 6) return null;
    return Float32Array.from(new Int16Array(bytes.buffer), (n) => (n / 32767) * RANGE);
  } catch {
    return null;
  }
}

export function packClay(clay) {
  return JSON.stringify({ ...clay, version: 2, positions: packPositions(clay.positions) });
}

export function unpackClay(text, mesh, materials) {
  let saved;
  try {
    saved = JSON.parse(text);
  } catch {
    return null;
  }
  if (saved?.version !== 2) return null;
  const positions = unpackPositions(saved.positions, mesh.count);
  const numbers = [saved.kneading, saved.dryness];
  if (!positions || !numbers.every(Number.isFinite) || saved.kneading < 0) return null;
  return {
    positions,
    kneading: saved.kneading,
    dryness: Math.min(1, Math.max(0, saved.dryness)),
    stage: saved.stage === 'fired' ? 'fired' : 'shape',
    material: materials.includes(saved.material) ? saved.material : materials[0],
    dabs: Array.isArray(saved.dabs) ? saved.dabs.filter(validDab).slice(0, MAX_DABS) : [],
    turn: validTurn(saved.turn) ? saved.turn : [0, 0, 0, 1],
    firedColors: readColors(saved.firedColors),
  };
}

const validTurn = (turn) =>
  Array.isArray(turn) && turn.length === 4 && turn.every(Number.isFinite) &&
  Math.abs(Math.hypot(...turn) - 1) < 0.05;

function readColors(colors) {
  if (!Array.isArray(colors) || colors.length !== glazeColors.length) return null;
  const parts = colors.map((color) => /^hsl\((-?[\d.]+), ([\d.]+)%, ([\d.]+)%\)$/.exec(color)?.slice(1).map(Number));
  return parts.every((hsl) => hsl?.every(Number.isFinite)) ? parts.map((hsl) => glazeCSS(...hsl)) : null;
}

export function saveClay(clay, store = localStorage) {
  store.setItem(SAVED_CLAY_KEY, packClay(clay));
}

export function forgetClay(store = localStorage) {
  store.removeItem(SAVED_CLAY_KEY);
  // The flat version stays on disk, marked as already replaced.
  const outline = readOutline(store.getItem(OUTLINE_CLAY_KEY));
  if (outline)
    store.setItem(OUTLINE_CLAY_KEY, JSON.stringify({ ...outline, restarted: true }));
}

export function loadClay(mesh, materials, store = localStorage) {
  try {
    const saved = store.getItem(SAVED_CLAY_KEY);
    if (saved) return unpackClay(saved, mesh, materials);
    const outline = readOutline(store.getItem(OUTLINE_CLAY_KEY));
    if (!outline || outline.restarted === true) return null;
    return unpackClay(packClay(clayFromOutline(outline, mesh)), mesh, materials);
  } catch (error) {
    console.warn('Could not read the saved clay.', error);
    return null;
  }
}
