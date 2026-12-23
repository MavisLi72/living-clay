// What a hold on the clay must survive, and what must not count as one.
import { expect, hold, test } from './fixtures.js';

const OPEN = 0.06;
const GRIP = 0.7;
const FIST = 0.95;
const ease = (t) => t * t * (3 - 2 * t);
const over = (steps, moment) => Array.from({ length: steps + 1 }, (_, i) => moment(ease(i / steps)));
const mix = (a, b, t) => a + (b - a) * t;
const hand = (x, y, curl, more = {}) => ({ pose: { curl, ...more }, x, y });

// The furthest any part of the clay has moved since `watch`, in clay radii.
const watch = (page) => page.evaluate(async () => { window.earlier = (await import('/sketch.js')).studio.clay.positions; });
const moved = (page) => page.evaluate(async () => {
  const { positions } = (await import('/sketch.js')).studio.clay;
  let most = 0;
  for (let i = 0; i < positions.length; i += 3) most = Math.max(most, Math.hypot(...[0, 1, 2].map((n) => positions[i + n] - window.earlier[i + n])));
  return most;
});
const scale = (page) => page.evaluate(async () => (await import('/sketch.js')).stage.unitsPerPixel);

test('a fist resting on the other side does not stop the wheel from turning', async ({ studio }) => {
  await studio.begin();
  const { box, turn } = await studio.state();
  const resting = hand(box.x + 330, box.bottom + 190, FIST, { side: -1 });
  const at = (dx, curl) => [hand(box.x + dx, box.bottom + 110, curl), resting];
  await studio.play([...hold(at(-150, OPEN), 8), ...hold(at(-150, FIST), 6), ...over(16, (t) => at(mix(-150, 100, t), FIST))]);
  const after = await studio.state();
  expect(Math.abs(after.turn[1] - turn[1])).toBeGreaterThan(0.2);
  expect(after.kneading).toBe(0);
});

test('a hand that only trembles does not dig its way in', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const at = (dx, dy, curl) => [hand(box.x + dx, box.y + dy, curl)];
  await studio.play([...hold(at(0, 0, OPEN), 8), ...over(6, (t) => at(0, 0, mix(OPEN, GRIP, t))), ...hold(at(0, 0, GRIP), 12)]);
  await watch(page);
  await studio.play(Array.from({ length: 120 }, (_, i) => at(Math.sin(i * 2.3) * 3, Math.cos(i * 1.7) * 3, GRIP + Math.sin(i * 1.9) * 0.05)));
  expect(await moved(page)).toBeLessThan(0.3);
});

test('taking hold stops a spinning wheel', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const at = (curl) => [hand(box.x, box.y, curl)];
  await studio.play(hold(at(OPEN), 8));
  await page.evaluate(async () => (await import('/sketch.js')).stage.spin.set(4, 0));
  await studio.play(hold(at(GRIP), 8));
  const spin = await page.evaluate(async () => (await import('/sketch.js')).stage.spin.length());
  expect((await studio.state()).undo).toBe(1);
  expect(spin).toBeLessThan(0.01);
});

test('the view keeps still while hands are on the clay, and catches up after', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const at = (up, curl) => [hand(box.x, box.y - up, curl)];
  await studio.play([...hold(at(110, OPEN), 8), ...over(6, (t) => at(110, mix(OPEN, GRIP, t))), ...hold(at(110, GRIP), 3)]);
  const before = await scale(page);
  await studio.play(over(24, (t) => at(mix(110, 330, t), GRIP)));
  expect(await scale(page)).toBeCloseTo(before, 7);
  await studio.play([...hold(at(330, OPEN), 6), ...hold([], 20)]);
  await studio.settle();
  expect(await scale(page)).toBeGreaterThan(before * 1.05);
});

test('a fist that closes over the shelf picks nothing up, a pinch does', async ({ page, studio }) => {
  await studio.begin();
  const { material } = await studio.state();
  const other = page.locator('#materials button').nth(3);
  const { x, y, width, height } = await other.boundingBox();
  const spot = { x: x + width / 2, y: y + height / 2 };
  const over = (pose) => hold([{ pose, ...spot }], 8);
  await studio.play([...over('open'), ...over('fist'), ...over('open')]);
  expect((await studio.state()).material).toBe(material);
  await studio.play([...over('open'), ...over('pinch'), ...over('open')]);
  expect((await studio.state()).material).not.toBe(material);
});

test('stepping back gives exactly the clay from before', async ({ page, studio }) => {
  await studio.begin();
  // A sharp point, which moving clay would round off.
  await page.evaluate(async () => {
    const { studio } = await import('/sketch.js');
    const positions = new Float32Array(studio.clay.positions);
    for (let axis = 0; axis < 3; axis++) positions[axis] *= 1.3;
    studio.set({ positions });
  });
  await watch(page);
  const { box } = await studio.state();
  const at = (dx, curl) => [hand(box.x + 100 + dx, box.y, curl)];
  await studio.play([...hold(at(0, OPEN), 8), ...hold(at(0, GRIP), 6), ...over(12, (t) => at(t * 90, GRIP))]);
  expect(await moved(page)).toBeGreaterThan(0.2);
  await page.evaluate(async () => (await import('/sketch.js')).studio.undo());
  await studio.play(hold([], 14));
  expect(await moved(page)).toBe(0);
});

test('a hold lasts through a change of step in the lesson, and early practice does not count', async ({ page, studio }) => {
  await studio.begin();
  await page.evaluate(async () => (await import('/sketch.js')).lesson.start(true));
  await studio.settle();
  const { box } = await studio.state();
  const at = (curl) => [hand(box.x, box.y, curl)];
  await studio.play([...hold(at(OPEN), 8), ...hold(at(GRIP), 6)]);
  await page.evaluate(async () => {
    const { lesson } = await import('/sketch.js');
    ['knead', 'knead', 'knead', 'pull', 'pull', 'pull'].forEach((move) => lesson.practised(move));
  });
  await studio.play(hold(at(GRIP), 30));
  await expect(page.locator('#lesson-title')).toHaveText('Pull');
  await expect(page.locator('#lesson-dots .done')).toHaveCount(0);
  expect(await page.evaluate(async () => (await import('/sketch.js')).tools.kneading)).toBe(true);
});
