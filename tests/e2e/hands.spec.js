import { between, expect, hold, test } from './fixtures.js';

test('a pinch pulls the clay and lets go when the fingers open', async ({ studio }) => {
  await studio.begin();
  const { box, shape, turn } = await studio.state();
  const grip = { x: box.right - 10, y: box.y };
  const far = { x: box.right + 130, y: box.y };
  await studio.play([...hold([{ pose: 'open', ...grip }], 8), ...hold([{ pose: 'pinch', ...grip }], 5), ...between(grip, far, 16, 'pinch')]);
  const pulled = await studio.state();
  expect(pulled.turn).toEqual(turn);
  expect(pulled.shape[0]).toBeGreaterThan(shape[0] + 0.15);
  await studio.play([...hold([{ pose: 'open', ...far }], 8), ...between(far, { x: far.x, y: far.y - 150 }, 8, 'open')]);
  expect((await studio.state()).kneading).toBeCloseTo(pulled.kneading, 1);
});

test('a pinch beside the clay leaves the wheel still', async ({ studio }) => {
  await studio.begin();
  const { box, turn } = await studio.state();
  const [from, to] = [-110, 110].map((dx) => ({ x: box.x + dx, y: box.bottom + 90 }));
  await studio.play([...hold([{ pose: 'open', ...from }], 8), ...hold([{ pose: 'pinch', ...from }], 5), ...between(from, to, 14, 'pinch')]);
  const turned = await studio.state();
  expect(turned.turn).toEqual(turn);
  expect(turned.kneading).toBe(0);
});

test('two fists moving together squeeze the clay', async ({ studio }) => {
  await studio.begin();
  const { box, shape } = await studio.state();
  const fists = (gap) => [-1, 1].map((side) => ({ pose: 'fist', x: box.x + side * gap, y: box.y }));
  const start = (box.right - box.left) / 2 + 60;
  await studio.play([...hold(fists(start), 8), ...Array.from({ length: 24 }, (_, i) => fists(start - i * 6)), ...hold(fists(start - 140), 6)]);
  const squeezed = await studio.state();
  expect(squeezed.shape[0] - squeezed.shape[3]).toBeLessThan(shape[0] - shape[3] - 0.08);
  expect(squeezed.shape[1] - squeezed.shape[4]).toBeGreaterThan(shape[1] - shape[4]);
});

test('a pointing finger paints, and a pinch works buttons and the slider', async ({ page, studio }) => {
  await studio.begin();
  const centre = async (selector) => {
    // A trial click waits for the control to finish sliding into place.
    await page.locator(selector).click({ trial: true });
    const { x, y, width, height } = await page.locator(selector).boundingBox();
    return { x: x + width / 2, y: y + height / 2, left: x };
  };
  const pinchOn = (spot) => [...hold([{ pose: 'open', ...spot }], 10), ...hold([{ pose: 'pinch', ...spot }], 6), ...hold([{ pose: 'open', ...spot }], 6)];
  await studio.play(pinchOn(await centre('[data-step=glaze]')));
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'glaze');
  await studio.play(hold([], 12));
  await studio.settle();

  const { box } = await studio.state();
  await studio.play(between({ x: box.x - 70, y: box.y }, { x: box.x + 70, y: box.y }, 16, 'point'));
  expect((await studio.state()).dabs).toBeGreaterThan(5);

  await studio.play(hold([], 20));
  const slider = await centre('#intensity');
  const low = { x: slider.left + 20, y: slider.y };
  await studio.play([...hold([{ pose: 'open', x: slider.x, y: slider.y }], 10), ...hold([{ pose: 'pinch', x: slider.x, y: slider.y }], 5), ...between(slider, low, 10, 'pinch'), ...hold([{ pose: 'pinch', ...low }], 8)]);
  expect(Number(await page.locator('#intensity').inputValue())).toBeLessThan(20);
});

test('the clay stays in the fingers however far they pull', async ({ studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const before = await studio.edge();
  const grip = { x: before - 10, y: box.y };
  const far = { x: grip.x + 120, y: box.y };
  await studio.play([...hold([{ pose: 'open', ...grip }], 8), ...hold([{ pose: 'pinch', ...grip }], 5), ...between(grip, far, 16, 'pinch'), ...hold([{ pose: 'pinch', ...far }], 10)]);
  const travelled = (await studio.edge()) - before;
  expect(travelled).toBeGreaterThan(100);
  expect(travelled).toBeLessThan(135);
});

test('relaxed fingers can take hold, and relaxing them lets go', async ({ studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const grip = { x: box.right - 10, y: box.y };
  const far = { x: grip.x + 80, y: box.y };
  await studio.play([...hold([{ pose: 'relaxed', ...grip }], 8), ...hold([{ pose: 'pinch', ...grip }], 5), ...between(grip, far, 12, 'pinch'), ...hold([{ pose: 'pinch', ...far }], 8)]);
  const pulled = await studio.state();
  expect(pulled.kneading).toBeGreaterThan(0);
  await studio.play([...hold([{ pose: 'relaxed', ...far }], 8), ...between(far, { x: far.x, y: far.y - 160 }, 8, 'relaxed')]);
  const after = await studio.state();
  expect(after.shape[0]).toBeCloseTo(pulled.shape[0], 1);
  expect(after.shape[1]).toBeCloseTo(pulled.shape[1], 1);
});

test('an open hand passing over the clay leaves no glaze', async ({ page, studio }) => {
  await studio.begin();
  await page.click('[data-step=glaze]');
  await studio.settle();
  const { box } = await studio.state();
  await studio.play(between({ x: box.x - 80, y: box.y }, { x: box.x + 80, y: box.y }, 16, 'open'));
  expect((await studio.state()).dabs).toBe(0);
});

test.describe('on a sharp display', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1440, height: 900 } });

  test('hands moving the clay get priority, and it is sharp again at rest', async ({ studio }) => {
    await studio.begin();
    const { box } = await studio.state();
    const grip = { x: box.right - 10, y: box.y };
    await studio.play([...hold([{ pose: 'open', ...grip }], 8), ...hold([{ pose: 'pinch', ...grip }], 5), ...between(grip, { x: grip.x + 60, y: grip.y }, 10, 'pinch')]);
    expect((await studio.state()).sharpness).toBeLessThan(1.4);
    await studio.play(hold([{ pose: 'open', ...grip }], 8));
    // A busy machine may have settled for less than 2, but never for this little.
    const rest = async () => {
      const { sharpness, sharpest } = await studio.state();
      return sharpness === sharpest && sharpness;
    };
    await expect.poll(rest).toBeGreaterThan(1.3);
  });
});

test('open hands can close into fists on the clay one after the other', async ({ studio }) => {
  await studio.begin();
  const { box, shape } = await studio.state();
  const [OPEN, CLOSING, FIST] = [0.06, 0.75, 1];
  const pair = (left, right, gap) => [{ pose: { curl: left, side: -1 }, x: box.x - gap, y: box.y }, { pose: { curl: right }, x: box.x + gap, y: box.y }];
  const both = (curl, gap) => pair(curl, curl, gap);
  const start = (box.right - box.left) / 2;
  await studio.play([
    ...hold(both(OPEN, start), 8), ...hold(pair(CLOSING, OPEN, start), 6), ...hold(both(FIST, start), 6),
    ...Array.from({ length: 20 }, (_, i) => both(FIST, start - i * 6)), ...hold(both(FIST, start - 114), 6),
  ]);
  const squeezed = await studio.state();
  expect(squeezed.shape[0] - squeezed.shape[3]).toBeLessThan(shape[0] - shape[3] - 0.25);
  expect(squeezed.undo).toBe(1);
});

test('only a pinch on the rim turns the wheel and releasing stops it', async ({ studio, page }) => {
  await studio.begin();
  const { turn } = await studio.state();
  const path = await studio.wheelPath();
  const at = (point, pose) => [{ ...point, pose }];
  await studio.play([...hold(at(path[0], 'open'), 8), ...hold(at(path[0], 'pinch'), 6),
    ...path.map((point) => at(point, 'pinch')), ...hold(at(path.at(-1), 'open'), 8)]);
  const after = await studio.state();
  expect(Math.abs(after.turn[1] - turn[1])).toBeGreaterThan(0.2);
  expect(after.kneading).toBe(0);
  expect(await page.evaluate(async () => (await import('/sketch.js')).stage.spin.length())).toBe(0);
});

test('a wheel pinch can cross the clay and reverse without letting go', async ({ studio }) => {
  await studio.begin();
  const { box, turn } = await studio.state();
  const [rim] = await studio.wheelPath();
  const through = { x: box.x, y: box.y };
  const right = { x: box.right + 45, y: box.y };
  await studio.play([...hold([{ pose: 'open', ...rim }], 8), ...hold([{ pose: 'pinch', ...rim }], 6),
    ...between(rim, through, 16, 'pinch'), ...hold([{ pose: 'pinch', ...through }], 6)]);
  const middle = await studio.state();
  await studio.play([...between(through, right, 16, 'pinch'), ...hold([{ pose: 'pinch', ...right }], 6)]);
  const beyond = await studio.state();
  await studio.play([...between(right, through, 16, 'pinch'), ...hold([{ pose: 'open', ...through }], 8)]);
  const back = await studio.state();
  expect(middle.turn[1] - turn[1]).toBeGreaterThan(0.08);
  expect(beyond.turn[1] - middle.turn[1]).toBeGreaterThan(0.08);
  expect(beyond.turn[1] - back.turn[1]).toBeGreaterThan(0.08);
  expect(back.kneading).toBe(0);
});
