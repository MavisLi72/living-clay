import { expect, hold, test } from './fixtures.js';

const inPage = (page, work, value) => page.evaluate(work, value);

test('pulling with two hands is one step back, not hundreds', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  const hands = (pose, spread) => [-1, 1].map((side) => ({ pose, x: (side < 0 ? box.left + 8 : box.right - 8) + side * spread, y: box.y }));
  await studio.play([...hold(hands('open', 0), 8), ...hold(hands('pinch', 0), 5), ...Array.from({ length: 16 }, (_, i) => hands('pinch', i * 7))]);
  const { undo, kneading } = await studio.state();
  expect(kneading).toBeGreaterThan(0);
  expect(undo).toBeLessThanOrEqual(2);
  expect(await page.locator('#undo').isEnabled()).toBe(true);
});

test('fists do nothing to the clay while the room is open, and the hand stays visible', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  await page.click('#visit-room');
  await expect(page.locator('#living-room')).toBeVisible();
  const fists = (gap) => [-1, 1].map((side) => ({ pose: 'fist', x: box.x + side * gap, y: box.y }));
  await studio.play([...hold(fists(260), 8), ...Array.from({ length: 20 }, (_, i) => fists(260 - i * 7))]);
  expect(await studio.state()).toMatchObject({ kneading: 0, undo: 0 });
  await studio.play(hold([{ pose: 'open', x: 500, y: 400 }], 14));
  const cursor = await page.locator('#living-room .hand-cursor').first().boundingBox();
  expect(Math.abs(cursor.x + cursor.width / 2 - 500)).toBeLessThan(12);
  expect(Math.abs(cursor.y + cursor.height / 2 - 400)).toBeLessThan(12);
});

test('the guide gives back the piece, its material, its turn, and its history', async ({ page, studio }) => {
  await studio.begin();
  await page.click('#materials [title=Wood]');
  const { box } = await studio.state();
  await studio.drag({ x: box.right - 8, y: box.y }, { x: box.right + 80, y: box.y });
  await studio.drag({ x: box.x - 60, y: box.bottom + 80 }, { x: box.x + 90, y: box.bottom + 80 });
  await studio.settle();
  await inPage(page, async () => (await import('/sketch.js')).studio.set({ dryness: 1 }));
  const before = await studio.state();
  await page.click('#guide');
  // Dried clay cannot be pulled, so practice is on a damp piece.
  await expect.poll(async () => (await studio.state()).dryness).toBeLessThan(0.1);
  await page.click('#lesson-skip');
  const after = await studio.state();
  expect(after).toMatchObject({ material: 'Wood', kneading: before.kneading, undo: before.undo });
  after.turn.forEach((n, i) => expect(n).toBeCloseTo(before.turn[i], 2));
  await expect(page.locator('#materials [title=Wood]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#undo')).toBeEnabled();
});

test('a second hand cannot grab a clay that is already being carried', async ({ page, studio }) => {
  await studio.begin();
  await page.click('#new-clay');
  await studio.settle();
  const { box } = await studio.state();
  const held = await inPage(page, async ({ x, y }) => {
    const { studio, tools } = await import('/sketch.js');
    const press = (id) => tools.press({ id, x, y, kind: 'touch', reach: 0 });
    const names = [press('one'), press('two')];
    tools.release('two', { dropped: true });
    const carried = studio.carried;
    tools.releaseAll();
    return { names, carried };
  }, box);
  expect(held).toEqual({ names: ['carry', null], carried: true });
});

test('a full coat of glaze says so instead of ignoring the brush', async ({ page, studio }) => {
  await studio.begin();
  await page.click('[data-step=glaze]');
  await studio.settle();
  await inPage(page, async () => {
    const { studio } = await import('/sketch.js');
    const { MAX_DABS } = await import('/clay/glaze.js');
    studio.set({ dabs: Array.from({ length: MAX_DABS }, () => [0, 0, 1, 7, 0, 0, 0, 7, 0, 3, 65]) });
  });
  const { box } = await studio.state();
  await studio.drag({ x: box.x - 30, y: box.y }, { x: box.x + 30, y: box.y });
  await expect(page.locator('#toast')).toContainText('glaze');
});

test('a new clay made mid-dance sits in the middle, and sounds follow the material', async ({ page, studio }) => {
  await studio.begin();
  const result = await inPage(page, async () => {
    const { sound, stage, studio } = await import('/sketch.js');
    const heard = [];
    const setMaterial = sound.setMaterial.bind(sound);
    sound.setMaterial = (name) => (heard.push(name), setMaterial(name));
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    studio.chooseMaterial('Glass');
    await frame();
    studio.undo();
    await frame();
    stage.piece.children.forEach((child) => child.position.set(0.1, 0.16, 0));
    studio.makeAnother();
    return { heard, offsets: stage.piece.children.map((child) => child.position.length()) };
  });
  expect(result.heard.at(-1)).toBe('Clay');
  expect(Math.max(...result.offsets)).toBe(0);
});

test('touch sounds switched back on load the material chosen meanwhile', async ({ page, studio }) => {
  await studio.begin();
  await page.waitForTimeout(300);
  await page.click('#touch-sound');
  await page.click('#materials [title=Wood]');
  const loaded = page.waitForRequest(/wood-1\.wav/, { timeout: 4000 });
  await page.click('#touch-sound');
  await loaded;
});
