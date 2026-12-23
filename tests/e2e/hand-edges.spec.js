// The awkward moments between one hand gesture and the next.
import { expect, hold, test } from './fixtures.js';

const fists = (box, gap, [left, right] = ['fist', 'fist']) => [{ pose: left, x: box.x - gap, y: box.y }, { pose: right, x: box.x + gap, y: box.y }];
const start = (box) => (box.right - box.left) / 2 + 60;
const close = (box, steps, from = start(box)) => Array.from({ length: steps }, (_, i) => fists(box, from - i * 6));
const width = ({ shape }) => shape[0] - shape[3];

test('opening the fists after a squeeze leaves the clay alone', async ({ studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const end = start(box) - 23 * 6;
  await studio.play([...hold(fists(box, start(box), ['open', 'open']), 8), ...hold(fists(box, start(box)), 6), ...close(box, 24), ...hold(fists(box, end), 6)]);
  const squeezed = await studio.state();
  // Uncurling fingers pass through something that looks just like a pinch.
  await studio.play([...hold(fists(box, end, ['pinch', 'pinch']), 6), ...hold(fists(box, end + 30, ['open', 'open']), 8)]);
  const after = await studio.state();
  expect(after.undo).toBe(1);
  after.turn.forEach((n, i) => expect(n).toBeCloseTo(squeezed.turn[i], 1));
  expect(width(after)).toBeCloseTo(width(squeezed), 1);
});

test('one misread moment does not end a squeeze', async ({ studio }) => {
  await studio.begin();
  const { box, shape } = await studio.state();
  const from = start(box);
  await studio.play([
    ...hold(fists(box, from), 8), ...close(box, 12), fists(box, from - 72, ['fist', 'open']),
    ...close(box, 12, from - 78), ...hold(fists(box, from - 144), 6),
  ]);
  expect(width(await studio.state())).toBeLessThan((shape[0] - shape[3]) * 0.8);
});

test('a squeeze cut short by the camera can still be undone, and so can the next', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  await studio.play([...hold(fists(box, start(box)), 8), ...close(box, 16)]);
  await page.evaluate(async () => (await import('/sketch.js')).camera.stop());
  await studio.play([...hold([], 14), ...hold(fists(box, start(box), ['open', 'open']), 8), ...hold(fists(box, start(box)), 8), ...close(box, 24)]);
  expect((await studio.state()).undo).toBe(2);
});

test.describe('the glaze slider', () => {
  const value = async (page) => Number(await page.locator('#intensity').inputValue());
  const grab = async (page, studio) => {
    await studio.begin();
    await page.click('[data-step=glaze]');
    await studio.settle();
    await page.waitForFunction(() => !document.getAnimations().some(({ playState, effect }) => playState === 'running' && effect.getTiming().iterations !== Infinity));
    const { x, y, width: wide, height } = await page.locator('#intensity').boundingBox();
    const spot = { x: x + wide * 0.72, y: y + height / 2 };
    await studio.play([...hold([{ pose: 'open', ...spot }], 10), ...hold([{ pose: 'pinch', ...spot }], 8)]);
    const held = await value(page);
    expect(held).toBeGreaterThan(68);
    return { spot, value: held };
  };

  test('keeps its setting when the fingers open', async ({ page, studio }) => {
    const { spot, value: before } = await grab(page, studio);
    // The palm stays put, so the space between the fingers drifts as they part.
    await studio.play(hold([{ pose: 'open', x: spot.x - 22, y: spot.y + 18 }], 8));
    expect(Math.abs((await value(page)) - before)).toBeLessThanOrEqual(4);
  });

  test('is let go when the step changes', async ({ page, studio }) => {
    const { spot, value: before } = await grab(page, studio);
    await studio.play([[{ pose: 'pinch', ...spot }]]);
    await page.evaluate(() => document.querySelector('[data-step=shape]').click());
    await studio.play(hold([{ pose: 'pinch', ...spot }], 25));
    expect(await value(page)).toBe(before);
  });
});

test('the tip of a long horn leaning toward the viewer can be held', async ({ studio, page }) => {
  await studio.begin();
  const missed = await page.evaluate(async () => {
    const { stage, studio, tools } = await import('/sketch.js');
    const positions = new Float32Array(studio.clay.positions);
    for (let i = 0; i < positions.length; i += 3) {
      const out = Math.max(0, positions[i + 2] - 0.8);
      positions[i + 2] += out * 9;
    }
    studio.set({ positions });
    stage.setShape(positions);
    stage.turn(0, 0.5);
    stage.frameCamera(0, true);
    const screen = Array.from({ length: positions.length / 3 }, (_, v) => stage.toScreen(stage.toWorld(positions.subarray(v * 3, v * 3 + 3))));
    const lowest = screen.reduce((a, b) => (b.y > a.y ? b : a));
    return [6, 14, 22].filter((up) => !tools.hit(lowest.x, lowest.y - up));
  });
  expect(missed).toEqual([]);
});
