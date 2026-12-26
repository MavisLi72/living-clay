import { expect, test } from './fixtures.js';

test('pulling reshapes the clay, and undo and redo step through it', async ({ page, studio }) => {
  await studio.begin();
  const before = await studio.state();
  const { box } = before;
  await studio.drag({ x: box.right - 8, y: box.y }, { x: box.right + 110, y: box.y - 40 });
  const pulled = await studio.state();
  expect(pulled.shape[0]).toBeGreaterThan(before.shape[0] + 0.15);
  expect(pulled.kneading).toBeGreaterThan(0);
  await page.click('#undo');
  expect((await studio.state()).shape[0]).toBeCloseTo(before.shape[0], 1);
  await page.click('#redo');
  expect((await studio.state()).kneading).toBeCloseTo(pulled.kneading, 5);
});

test('dragging beside the clay turns it, and so do the arrow keys', async ({ page, studio }) => {
  await studio.begin();
  const { box, turn, shape } = await studio.state();
  await studio.drag({ x: box.x - 80, y: box.bottom + 80 }, { x: box.x + 80, y: box.bottom + 80 });
  const dragged = await studio.state();
  expect(Math.abs(dragged.turn[1] - turn[1])).toBeGreaterThan(0.2);
  expect(dragged.undo).toBe(0);
  await studio.settle();
  const still = await studio.state();
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(500);
  expect(Math.abs((await studio.state()).turn[0] - still.turn[0])).toBeGreaterThan(0.1);
  expect(shape).toHaveLength(6);
});

test('the lesson ends once every move has been tried', async ({ page, studio }) => {
  await page.click('#start-mouse');
  await expect(page.locator('#lesson-title')).toHaveText('Pull');
  await studio.settle();
  for (let i = 0; i < 3; i++) {
    const { box } = await studio.state();
    await studio.drag({ x: box.right - 8, y: box.y }, { x: box.right + 60, y: box.y });
    await page.waitForTimeout(60);
  }
  await expect(page.locator('#lesson-title')).toHaveText('Turn');
  for (let i = 0; i < 2; i++) {
    const { box } = await studio.state();
    await studio.drag({ x: box.x - 90, y: box.bottom + 70 }, { x: box.x + 90, y: box.bottom + 70 });
    await page.waitForTimeout(60);
  }
  await expect(page.locator('#lesson')).toBeHidden();
  expect((await studio.state()).kneading).toBe(0);
});

test('every material can be chosen', async ({ page, studio }) => {
  await studio.begin();
  for (const button of await page.locator('#materials button').all()) {
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect((await studio.state()).material).toBe(await button.getAttribute('title'));
  }
});

test('dry clay asks for water and softens again', async ({ page, studio }) => {
  await studio.begin();
  await page.evaluate(async () => {
    const { studio } = await import('/sketch.js');
    studio.set({ kneading: 12, dryness: 0.9999 });
    studio.settledAt = -1e6;
  });
  await expect(page.locator('#speech')).toContainText('water');
  const drop = await page.evaluate(async () => {
    const { stage, studio } = await import('/sketch.js');
    return stage.toScreen(studio.droplet.position);
  });
  const { box } = await studio.state();
  await studio.drag(drop, box);
  expect((await studio.state()).dryness).toBeLessThan(0.01);
});

test('new clay is thrown through the ring, and undo brings the old one back', async ({ page, studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  await studio.drag({ x: box.right - 8, y: box.y }, { x: box.right + 90, y: box.y });
  const { kneading } = await studio.state();
  await page.click('#new-clay');
  await studio.settle();
  const ring = await page.evaluate(async () => (await import('/sketch.js')).tools.ring);
  await studio.drag((await studio.state()).box, ring);
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'shape');
  expect((await studio.state()).kneading).toBe(0);
  await page.click('#undo');
  expect((await studio.state()).kneading).toBeCloseTo(kneading, 5);
});

test('a blocked camera leaves the mouse working and says how to allow it', async ({ page, studio }) => {
  // Permission is requested before the player chooses an input method.
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.locator('#camera')).toHaveAttribute('data-state', /blocked|missing/, { timeout: 20_000 });
  await page.click('#start-hands');
  await expect(page.locator('#camera')).toHaveAttribute('data-state', /blocked|missing/, { timeout: 20_000 });
  await expect(page.locator('#toast')).not.toBeEmpty();
  await page.click('#lesson-skip');
  await studio.settle();
  const { box } = await studio.state();
  await studio.drag({ x: box.right - 8, y: box.y }, { x: box.right + 90, y: box.y });
  expect((await studio.state()).kneading).toBeGreaterThan(0);
});

test('a quick flick pulls the clay all the way', async ({ studio }) => {
  await studio.begin();
  const { box } = await studio.state();
  await studio.drag({ x: box.right - 10, y: box.y }, { x: box.right + 90, y: box.y }, 3);
  expect((await studio.state()).box.right - box.right).toBeGreaterThan(60);
});
