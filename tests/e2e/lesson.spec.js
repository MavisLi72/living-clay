// The lesson with a camera: doing what the ghost hands show completes each step.
import { expect, hold, test } from './fixtures.js';

const OPEN = 0.06;
const ease = (t) => t * t * (3 - 2 * t);
const over = (steps, moment) => Array.from({ length: steps + 1 }, (_, i) => moment(ease(i / steps)));
const mix = (a, b, t) => a + (b - a) * t;

test('kneading, pulling, pressing, and turning by hand complete the lesson', async ({ page, studio }) => {
  await studio.begin();
  await page.evaluate(async () => (await import('/sketch.js')).lesson.start(true));
  await studio.settle();
  const title = page.locator('#lesson-title');
  const { box } = await studio.state();
  const half = (box.right - box.left) / 2;
  const one = (u, v, curl) => [{ pose: { curl }, x: box.x + u * half, y: box.y - v * half }];

  await expect(title).toHaveText('Knead');
  const squeeze = [...over(8, (t) => one(0, 0, mix(0.3, 0.85, t))), ...over(8, (t) => one(0, 0, mix(0.85, 0.3, t)))];
  await studio.play([...hold(one(0, 0, OPEN), 8), ...squeeze, ...squeeze, ...squeeze, ...squeeze, ...hold(one(0, 0, OPEN), 6)]);
  await expect(title).toHaveText('Pull');

  const pull = [...hold(one(0.7, 0, OPEN), 8), ...hold(one(0.7, 0, 0.7), 5), ...over(12, (t) => one(mix(0.7, 1.3, t), 0, 0.7)), ...hold(one(1.3, 0, OPEN), 6), ...hold([], 14)];
  await studio.play([...pull, ...pull, ...pull]);
  await expect(title).toHaveText('Press');

  // The clay is longer now. Each press goes a little further than the last.
  const { box: long } = await studio.state();
  const reach = (long.right - long.left) / 2;
  const palms = (gap) => [1, -1].map((side) => ({ pose: { curl: OPEN, side, yaw: side * 1.3 }, x: long.x + side * gap * reach, y: long.y }));
  const press = (depth) => [...hold(palms(1.6), 8), ...over(24, (t) => palms(mix(1.6, depth, t))), ...over(8, (t) => palms(mix(depth, 1.7, t))), ...hold([], 14)];
  await studio.play([...press(0.75), ...press(0.5)]);
  await expect(title).toHaveText('Turn');

  // Below the clay, which looks taller or shorter from each side.
  for (let turn = 0; turn < 2; turn++) {
    const { box: now } = await studio.state();
    const below = (dx, curl) => [{ pose: { curl }, x: now.x + dx, y: now.bottom + 130 }];
    await studio.play([...hold(below(-130, OPEN), 8), ...hold(below(-130, 0.95), 5), ...over(14, (t) => below(mix(-130, 130, t), 0.95)), ...hold(below(130, OPEN), 8)]);
    if (turn === 0) await studio.settle();
  }
  await expect(page.locator('#lesson')).toBeHidden();
  // The practice piece is put away again, and with it everything done to it.
  expect(await studio.state()).toMatchObject({ kneading: 0, undo: 0 });
});
