import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extents } from '../clay/geometry.js';
import { glazeColors } from '../clay/glaze.js';
import { createClayMesh, freshClay } from '../clay/mesh.js';
import { OUTLINE_CLAY_KEY, SAVED_CLAY_KEY, forgetClay, loadClay, packClay, saveClay, unpackClay } from '../clay/storage.js';

const mesh = createClayMesh(12);
const materials = ['Clay', 'Wood'];
const clay = {
  positions: freshClay(mesh),
  kneading: 120,
  dryness: 0.2,
  stage: 'fired',
  material: 'Wood',
  dabs: [[0, 0, 1, 7, 0, 0, 0, 7, 0, 3, 65]],
  turn: [0, 0, 0, 1],
  firedColors: glazeColors.map(() => 'hsl(10.5, 20%, 30%)'),
};
const memory = (entries = {}) => {
  const map = new Map(Object.entries(entries));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
};
const outline = (extra = {}) => ({
  x: 450, y: 264, interaction: 500, potteryStage: 'fired', surfaceTexture: 'Wood',
  firedColors: clay.firedColors,
  points: Array.from({ length: 100 }, (_, i) => {
    const angle = (i / 100) * 2 * Math.PI;
    return [Math.cos(angle) * 170, Math.sin(angle) * 80];
  }),
  glazeStrokes: [[-40, 0, 40, 0, 4, 1000, 80], ['bad']],
  ...extra,
});

test('a saved clay comes back the same', () => {
  const store = memory();
  saveClay(clay, store);
  const loaded = loadClay(mesh, materials, store);
  loaded.positions.forEach((n, i) => assert.ok(Math.abs(n - clay.positions[i]) < 2e-4));
  assert.deepEqual({ ...loaded, positions: 0 }, { ...clay, positions: 0 });
});

test('damaged saves are ignored or repaired', () => {
  assert.equal(unpackClay('{nope', mesh, materials), null);
  assert.equal(unpackClay(JSON.stringify({ version: 2, positions: 'AAAA' }), mesh, materials), null);
  assert.equal(unpackClay(packClay({ ...clay, kneading: null }), mesh, materials), null);
  const odd = unpackClay(
    packClay({ ...clay, material: 'Lava', dabs: [[1]], turn: [9, 9, 9, 9], firedColors: ['url(x)'], dryness: 7 }),
    mesh, materials,
  );
  assert.equal(odd.material, 'Clay');
  assert.deepEqual([odd.dabs, odd.turn, odd.firedColors, odd.dryness], [[], [0, 0, 0, 1], null, 1]);
});

test('a flat clay from the 2D studio is inflated with its glaze', () => {
  const loaded = loadClay(mesh, materials, memory({ [OUTLINE_CLAY_KEY]: JSON.stringify(outline()) }));
  const { min, max } = extents(loaded.positions);
  assert.ok(max[0] - min[0] > 1.9 * (max[1] - min[1]));
  assert.ok(max[2] - min[2] > 0.8);
  assert.equal(loaded.stage, 'fired');
  assert.equal(loaded.material, 'Wood');
  assert.ok(loaded.dabs.length > 5 && loaded.dabs.every((dab) => dab[9] === 4));
});

test('a flat clay saved without a stage still counts as finished', () => {
  const store = memory({ [OUTLINE_CLAY_KEY]: JSON.stringify(outline({ potteryStage: undefined })) });
  assert.equal(loadClay(mesh, materials, store).stage, 'fired');
});

test('starting over retires the saved clay without deleting the flat one', () => {
  const store = memory({ [OUTLINE_CLAY_KEY]: JSON.stringify(outline()) });
  saveClay(clay, store);
  forgetClay(store);
  assert.equal(store.getItem(SAVED_CLAY_KEY), null);
  assert.equal(JSON.parse(store.getItem(OUTLINE_CLAY_KEY)).restarted, true);
  assert.equal(loadClay(mesh, materials, store), null);
});

test('fired colours saved with a hue below zero are read as the same colour', () => {
  const colors = glazeColors.map((_, i) => (i ? 'hsl(10.5, 20%, 30%)' : 'hsl(-2.5, 1%, 9%)'));
  const { firedColors } = unpackClay(packClay({ ...clay, firedColors: colors }), mesh, materials);
  assert.equal(firedColors[0], 'hsl(357.5, 1%, 9%)');
  assert.equal(firedColors[1], colors[1]);
});
