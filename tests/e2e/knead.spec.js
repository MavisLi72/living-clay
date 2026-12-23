// Whole hands in the clay: gathering, twisting, drawing out, pressing, turning.
import { expect, hold, test } from './fixtures.js';

const OPEN = 0.06;
const GRIP = 0.7;
const ease = (t) => t * t * (3 - 2 * t);
const over = (steps, moment) => Array.from({ length: steps + 1 }, (_, i) => moment(ease(i / steps)));
const mix = (a, b, t) => a + (b - a) * t;
const wide = ({ shape }) => shape[0] - shape[3];
const tall = ({ shape }) => shape[1] - shape[4];

// Hands placed in half-widths of the clay, measured from its middle.
const placer = (box) => ({ u, v, ...pose }) => {
  const half = (box.right - box.left) / 2;
  return { pose, x: box.x + u * half, y: box.y - v * half };
};
const sides = (make) => [1, -1].map(make);

// Open hands arrive, close, move, and open again where they end up.
async function work(studio, hands, steps = 26) {
  const { box } = await studio.state();
  const place = placer(box);
  const at = (t, curl) => hands(t).map((hand) => place({ ...hand, curl }));
  await studio.play([
    ...hold(at(0, OPEN), 8), ...over(8, (t) => at(0, mix(OPEN, GRIP, t))), ...hold(at(0, GRIP), 4),
    ...over(steps, (t) => at(t, GRIP)), ...hold(at(1, GRIP), 6),
  ]);
  const held = await studio.state();
  await studio.play([...over(6, (t) => at(1, mix(GRIP, OPEN, t))), ...hold(at(1, OPEN), 4), ...hold([], 12)]);
  return { held, after: await studio.state() };
}

// The furthest any part of the clay moved, in clay radii.
const watch = (page) => page.evaluate(async () => { window.earlier = (await import('/sketch.js')).studio.clay.positions; });
const moved = (page) => page.evaluate(async () => {
  const { positions } = (await import('/sketch.js')).studio.clay;
  let most = 0;
  for (let i = 0; i < positions.length; i += 3) most = Math.max(most, Math.hypot(...[0, 1, 2].map((n) => positions[i + n] - window.earlier[i + n])));
  return most;
});

test('a whole hand takes a handful and draws it out, and opening leaves it there', async ({ studio }) => {
  await studio.begin();
  const before = await studio.state();
  const { held, after } = await work(studio, (t) => [{ u: 0.6 + t * 0.6, v: 0.1 + t * 0.3 }]);
  expect(held.shape[0]).toBeGreaterThan(before.shape[0] + 0.25);
  expect(after.shape[0]).toBeCloseTo(held.shape[0], 1);
  expect(after.shape[1]).toBeCloseTo(held.shape[1], 1);
  expect(after.undo).toBe(1);
});

test('squeezing again and again in one place works the clay, as one step back', async ({ page, studio }) => {
  await studio.begin();
  await watch(page);
  const { box } = await studio.state();
  const place = placer(box);
  const at = (curl) => [place({ u: 0, v: 0.1, curl })];
  const squeeze = [...over(7, (t) => at(mix(0.55, 0.95, t))), ...over(7, (t) => at(mix(0.95, 0.55, t)))];
  await studio.play([...hold(at(OPEN), 8), ...over(5, (t) => at(mix(OPEN, 0.55, t))), ...squeeze, ...squeeze, ...squeeze]);
  expect(await moved(page)).toBeGreaterThan(0.15);
  const { kneading, undo, shape } = await studio.state();
  expect(kneading).toBeGreaterThan(0.5);
  expect(undo).toBe(1);
  // It is worked, not torn apart.
  expect(Math.max(...shape.map(Math.abs))).toBeLessThan(1.4);
});

test('turning the wrist twists the clay under the hand', async ({ page, studio }) => {
  await studio.begin();
  const twist = async (roll) => {
    await watch(page);
    await work(studio, (t) => [{ u: 0, v: 0.2, roll: roll * t - 0.3 }]);
    return moved(page);
  };
  const [still, turned] = [await twist(0), await twist(1.3)];
  expect(turned).toBeGreaterThan(still + 0.08);
});

test('two hands draw the clay out both ways', async ({ studio }) => {
  await studio.begin();
  const before = await studio.state();
  const { after } = await work(studio, (t) => sides((side) => ({ u: side * (0.7 + t * 0.6), v: 0, side })));
  expect(wide(after)).toBeGreaterThan(wide(before) + 0.6);
  expect(tall(after)).toBeLessThan(tall(before));
  expect(after.undo).toBe(1);
});

test('two hands moving together turn the clay and hardly dent it', async ({ page, studio }) => {
  await studio.begin();
  const { box, turn } = await studio.state();
  const place = placer(box);
  const at = (shift, curl) => sides((side) => place({ u: side * 0.6 + shift, v: 0, side, curl }));
  await studio.play([...hold(at(0, OPEN), 8), ...over(8, (t) => at(0, mix(OPEN, GRIP, t))), ...hold(at(0, GRIP), 10)]);
  await watch(page);
  await studio.play(over(24, (t) => at(t * 0.6, GRIP)));
  expect(Math.abs((await studio.state()).turn[1] - turn[1])).toBeGreaterThan(0.25);
  expect(await moved(page)).toBeLessThan(0.15);
});

test('two palms press the clay tall and narrow', async ({ studio }) => {
  await studio.begin();
  const before = await studio.state();
  const place = placer(before.box);
  const palms = (gap) => sides((side) => place({ u: side * gap, v: 0, side, yaw: side * 1.3, curl: OPEN }));
  await studio.play([...hold(palms(1.6), 8), ...over(28, (t) => palms(mix(1.6, 0.6, t))), ...hold(palms(0.6), 6), ...hold([], 12)]);
  const after = await studio.state();
  expect(wide(after)).toBeLessThan(wide(before) - 0.3);
  expect(tall(after)).toBeGreaterThan(tall(before) + 0.1);
  expect(after.undo).toBe(1);
});

test('a flat hand from above flattens the top', async ({ studio }) => {
  await studio.begin();
  const before = await studio.state();
  const place = placer(before.box);
  const flat = (v) => [place({ u: 0, v, roll: Math.PI / 2, pitch: 1.35, curl: OPEN })];
  await studio.play([...hold(flat(1.7), 8), ...over(26, (t) => flat(mix(1.7, 0.6, t))), ...hold(flat(0.6), 5)]);
  expect((await studio.state()).shape[1]).toBeLessThan(before.shape[1] - 0.1);
});

test('an open hand facing the camera can pass over the clay without touching it', async ({ studio }) => {
  await studio.begin();
  const place = placer((await studio.state()).box);
  await studio.play(over(24, (t) => [place({ u: mix(-1.6, 1.6, t), v: 0, curl: OPEN })]));
  expect(await studio.state()).toMatchObject({ kneading: 0, undo: 0 });
});

test('a closed hand beside the clay turns the wheel', async ({ studio }) => {
  await studio.begin();
  const { box, turn } = await studio.state();
  const at = (dx, curl) => [{ pose: { curl }, x: box.x + dx, y: box.bottom + 130 }];
  await studio.play([...hold(at(-110, OPEN), 8), ...hold(at(-110, 0.9), 6), ...over(16, (t) => at(mix(-110, 110, t), 0.9))]);
  const turned = await studio.state();
  expect(Math.abs(turned.turn[1] - turn[1])).toBeGreaterThan(0.2);
  expect(turned.kneading).toBe(0);
});

test('a hand that disappears while holding on lets go, and the next hand can take over', async ({ studio }) => {
  await studio.begin();
  const place = placer((await studio.state()).box);
  const at = (u, curl) => [place({ u, v: 0, curl })];
  const grab = [...hold(at(0.6, OPEN), 8), ...hold(at(0.6, GRIP), 6), ...over(10, (t) => at(mix(0.6, 1, t), GRIP))];
  await studio.play([...grab, ...hold([], 14)]);
  const first = await studio.state();
  await studio.play([...grab, ...hold([], 34)]);
  const second = await studio.state();
  expect(second.shape[0]).toBeGreaterThan(first.shape[0]);
  expect(second.undo).toBeLessThanOrEqual(2);
});

test('pointing after a fist paints instead of holding on', async ({ page, studio }) => {
  await studio.begin();
  await page.click('[data-step=glaze]');
  await studio.settle();
  const { box, turn } = await studio.state();
  const at = (dx, curl) => [{ pose: { curl, thumb: 0.9 }, x: box.x + dx, y: box.y + 90 }];
  await studio.play([...hold(at(-60, OPEN), 8), ...hold(at(-60, 0.95), 8), ...hold(at(-60, [0, 1, 1, 1]), 8), ...over(16, (t) => at(mix(-60, 60, t), [0, 1, 1, 1]))]);
  const after = await studio.state();
  expect(after.dabs).toBeGreaterThan(5);
  after.turn.forEach((n, i) => expect(n).toBeCloseTo(turn[i], 1));
});
