import { expect, test } from './fixtures.js';

const quick = (page) => page.emulateMedia({ reducedMotion: 'reduce' });

async function glazeAndFire(page, studio, material = 'Clay') {
  await studio.begin();
  const { box } = await studio.state();
  await studio.drag({ x: box.right - 8, y: box.y }, { x: box.right + 90, y: box.y - 40 });
  if (material !== 'Clay') await page.click(`#materials [title=${material}]`);
  await page.click('[data-step=glaze]');
  await studio.settle();
  await page.click('#glazes [title=Lagoon]');
  const middle = (await studio.state()).box;
  await studio.drag({ x: middle.x - 70, y: middle.y + 30 }, { x: middle.x + 70, y: middle.y + 30 });
  expect((await studio.state()).dabs).toBeGreaterThan(5);
  await page.click('[data-step=kiln]');
  await studio.settle();
  const mouth = await page.evaluate(async () => {
    const { stage, studio } = await import('/sketch.js');
    return stage.toScreen(studio.kiln.mouth);
  });
  await studio.drag((await studio.state()).box, mouth, 20);
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'firing');
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'fired', { timeout: 8000 });
}

test('a glazed clay is fired, downloaded, and still there after a reload', async ({ page, studio }) => {
  await glazeAndFire(page, studio, 'Jelly');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#download-clay')]);
  expect(download.suggestedFilename()).toBe('living-clay.png');
  const { dabs, shape } = await studio.state();
  await page.reload();
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'fired');
  const again = await studio.state();
  expect(again).toMatchObject({ dabs, material: 'Jelly' });
  again.shape.forEach((n, i) => expect(n).toBeCloseTo(shape[i], 2));
});

test('a fired friend joins the room, waves, and leaves the wheel free', async ({ page, studio, residents }) => {
  await quick(page);
  await glazeAndFire(page, studio, 'Sponge');
  await studio.settle();
  const { box } = await studio.state();
  await page.mouse.click(box.x, box.y);
  await expect(page.locator('#speech')).toHaveText('Hi, friend!');
  await page.click('#room-enter');
  await page.fill('#clay-name', 'Pip');
  await page.click('#join-submit');
  await expect(page.locator('.room-name')).toHaveText('Pip');
  await page.locator('.room-clay').click();
  await expect(page.locator('.room-greeting')).toBeVisible();
  expect(residents).toHaveLength(1);
  expect(residents[0]).toMatchObject({ name: 'Pip', material: 'Sponge' });
  expect(JSON.stringify(residents[0]).length).toBeLessThan(220_000);
  await page.click('#room-back');
  await page.click('#create-clay');
  await expect(page.locator('body')).toHaveAttribute('data-scene', 'shape');
  expect(await studio.state()).toMatchObject({ kneading: 0, dabs: 0, material: 'Clay' });
});

test('everything stays inside a phone screen', async ({ page, studio }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await glazeAndFire(page, studio);
  await studio.settle();
  const { box } = await studio.state();
  expect(box.left).toBeGreaterThan(0);
  expect(box.right).toBeLessThan(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  for (const button of await page.locator('#finale button').all()) {
    const { x, width } = await button.boundingBox();
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(390);
  }
});
