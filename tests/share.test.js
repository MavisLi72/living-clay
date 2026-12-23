import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Share } from '../scene/share.js';

const window = { width: 1440, height: 900 };
const report = (share, delay, times) => Array.from({ length: times }, () => share.report(delay));

test('hands in view leave the graphics card room on a sharp display', () => {
  const ratio = new Share().ratio(2, window);
  assert.ok(ratio > 1.1 && ratio < 1.4, `drew at ${ratio}`);
});

test('a small window, or a plain display, keeps its sharpness', () => {
  assert.equal(new Share().ratio(2, { width: 390, height: 844 }), 2);
  assert.equal(new Share().ratio(1, window), 1);
});

test('late hands take more room, but the clay never turns to mush', () => {
  const share = new Share();
  const before = share.ratio(2, window);
  report(share, 30, 40);
  assert.equal(share.ratio(2, window), before);
  report(share, 90, 8);
  assert.ok(share.ratio(2, window) < before);
  report(share, 90, 400);
  assert.ok(share.ratio(2, window) >= 0.9);
});

test('sharpness comes back once looking for hands is quick again', () => {
  const share = new Share();
  const before = share.ratio(2, window);
  report(share, 90, 8);
  assert.ok(share.ratio(2, window) < before);
  report(share, 30, 900);
  assert.equal(share.ratio(2, window), before);
});

test('sharpness is not given up when that does not help', () => {
  const share = new Share();
  const before = share.ratio(2, window);
  const seen = Array.from({ length: 600 }, () => (share.report(60), share.ratio(2, window)));
  assert.equal(seen.at(-1), before);
  assert.ok(seen.filter((ratio) => ratio < before).length < 60);
});

// Draw some frames, reporting how late the hands are: `delayFor(ratio, halved)`.
// Returns the share of frames that were drawn.
function draw(share, frames, delayFor) {
  let drawn = 0;
  let before = false;
  for (let i = 0; i < frames; i++) {
    const ratio = share.ratio(2, window);
    const skipped = share.skip();
    if (!skipped) drawn++;
    if (i % 2) share.report(delayFor(ratio, skipped || before));
    before = skipped;
  }
  return drawn / frames;
}

test('when fewer pixels are not enough, every other frame is left out, and comes back later', () => {
  const share = new Share();
  // A graphics card so busy that only leaving frames out frees it.
  const busy = (ratio, halved) => (halved ? 32 : 60 + (ratio - 0.9) * 400);
  assert.equal(draw(share, 20, busy), 1);
  draw(share, 60, busy);
  assert.ok(Math.abs(draw(share, 40, busy) - 0.5) < 0.06);
  assert.ok(share.ratio(2, window) >= 0.9);
  draw(share, 6000, () => 30);
  assert.equal(draw(share, 40, () => 30), 1);
  assert.ok(share.ratio(2, window) > 1.2);
});

test('no frame is left out while hands are found in good time', () => {
  assert.equal(draw(new Share(), 200, () => 30), 1);
});
