import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Quality } from '../scene/quality.js';

// Run frames whose length depends on the pixel ratio; returns every ratio used.
function run(quality, frames, cost) {
  const used = [];
  for (let i = 0; i < frames; i++) used.push(quality.next(cost(used.at(-1) ?? quality.ratio)));
  return used;
}

test('a fast machine keeps full sharpness', () => {
  assert.deepEqual([...new Set(run(new Quality(2), 600, () => 16.7))], [2]);
});

test('a slow machine gives up sharpness only until it is quick enough', () => {
  const quality = new Quality(2);
  run(quality, 1200, (ratio) => Math.max(16.7, 11 * ratio * ratio));
  assert.ok(quality.ratio < 1.6 && quality.ratio > 1.1, `settled at ${quality.ratio}`);
});

test('a display capped at 30 frames per second gets its sharpness back', () => {
  const quality = new Quality(2);
  run(quality, 1200, () => 33.3);
  assert.equal(quality.ratio, 2);
  assert.deepEqual([...new Set(run(quality, 600, () => 33.3))], [2]);
});

test('one long stall is not mistaken for a slow machine', () => {
  const quality = new Quality(2);
  run(quality, 300, () => 16.7);
  quality.next(4000);
  run(quality, 300, () => 16.7);
  assert.equal(quality.ratio, 2);
});
