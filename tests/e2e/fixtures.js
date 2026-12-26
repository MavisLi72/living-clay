// A studio page that never reaches the live room, plus made-up hands to drive it.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test as base, expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '../..');

async function saveCoverage(page, name) {
  const scripts = await page.coverage.stopJSCoverage();
  const result = scripts
    .filter(({ url }) => url.startsWith('http://127.0.0.1') && url.endsWith('.js'))
    .map(({ url, scriptId, functions }) => ({ url: `file://${root}${new URL(url).pathname}`, scriptId, functions }));
  const folder = path.join(root, 'coverage/raw');
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, `browser-${name}.json`), JSON.stringify({ result }));
}

export const test = base.extend({
  // Residents of a pretend room server.
  residents: async ({}, use) => use([]),

  studio: async ({ page, residents }, use, info) => {
    const problems = [];
    page.on('pageerror', (error) => problems.push(error.message));
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    await page.route(/workers\.dev/, (route) => {
      const request = route.request();
      if (request.method() !== 'POST') return route.fulfill({ headers, json: { room: 1, totalRooms: 1, residents } });
      residents.push(request.postDataJSON());
      return route.fulfill({ status: 201, headers, json: { room: 1 } });
    });
    if (process.env.COVERAGE) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await page.goto('/');
    await expect(page.locator('body')).toHaveAttribute('data-scene', 'start');
    await use(new StudioPage(page));
    if (process.env.COVERAGE) await saveCoverage(page, info.testId);
    expect(problems).toEqual([]);
  },
});

export class StudioPage {
  constructor(page) {
    this.page = page;
  }

  // Begin with the mouse and leave the lesson.
  async begin() {
    await this.page.click('#start-mouse');
    await this.page.click('#lesson-skip');
    await expect(this.page.locator('body')).toHaveAttribute('data-scene', 'shape');
    await this.settle();
  }

  // Wait until the framing camera and the wheel have stopped moving.
  settle() {
    const motion = () => this.page.evaluate(async () => {
      const { stage } = await import('/sketch.js');
      // A change of layout reaches the framing a frame or two later.
      for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
      return Math.max(Math.abs(stage.framing.scale / stage.framing.target - 1), stage.spin.length() / 4);
    });
    return expect.poll(motion, { intervals: [50] }).toBeLessThan(0.003);
  }

  wheelPath() {
    return this.page.evaluate(async () => {
      const { stage } = await import('/sketch.js');
      return Array.from({ length: 19 }, (_, i) => stage.wheelPoint((i - 9) * 0.052));
    });
  }

  state() {
    return this.page.evaluate(async () => {
      const { stage, studio } = await import('/sketch.js');
      const { clay } = studio;
      return {
        scene: studio.scene, lesson: studio.lesson, kneading: clay.kneading, material: clay.material, dabs: clay.dabs.length,
        dryness: clay.dryness, turn: stage.piece.quaternion.toArray(), shape: [...stage.box.max, ...stage.box.min],
        box: stage.screenBox(), undo: studio.undoStack.length, sharpness: stage.renderer.getPixelRatio(), sharpest: stage.quality.ratio,
      };
    });
  }

  // The clay's right edge as it is really seen, nearness to the viewer included.
  edge() {
    return this.page.evaluate(async () => {
      const { stage, studio } = await import('/sketch.js');
      const { positions } = studio.clay;
      let right = -Infinity;
      for (let i = 0; i < positions.length; i += 3) right = Math.max(right, stage.toScreen(stage.toWorld(positions.subarray(i, i + 3))).x);
      return right;
    });
  }

  async drag(from, to, steps = 14) {
    const { mouse } = this.page;
    await mouse.move(from.x, from.y);
    await mouse.down();
    for (let i = 1; i <= steps; i++) {
      await mouse.move(from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
      await this.page.waitForTimeout(16);
    }
    await mouse.up();
  }

  // Play a list of moments, each a list of hands: { pose, x, y } in window pixels.
  // A named pose acts at (x, y); a pose given as { curl, roll … } has its palm there.
  play(moments, gap = 33) {
    return this.page.evaluate(async ({ moments, gap, poses }) => {
      const [{ stage, tracker }, { poseHand }, { handSize }] = await Promise.all([import('/sketch.js'), import('/hands/model.js'), import('/hands/view.js')]);
      const { width, height } = stage.view;
      const spanX = Math.max(width, (height * 4) / 3) * 1.2;
      const spanY = spanX * 0.75;
      for (const hands of moments) {
        const now = performance.now();
        tracker.update(hands.map(({ pose, x, y }) => {
          const drawn = typeof pose === 'string'
            ? { points: poses[pose].map(([px, py]) => ({ x: x + px, y: y + py })), view: poses[pose].map(([px, py, z = 0]) => ({ x: px, y: -py, z })) }
            : poseHand({ x, y, size: handSize(stage.view), ...pose });
          return {
            points: drawn.points.map((p) => ({ x: 0.5 - (p.x - width / 2) / spanX, y: 0.5 + (p.y - height / 2) / spanY, z: 0 })),
            world: drawn.view.map((p) => ({ x: -p.x, y: -p.y, z: p.z })),
          };
        }), now);
        await new Promise((resolve) => setTimeout(resolve, gap));
      }
    }, { moments, gap, poses });
  }
}

// Hands in pixels, relative to where they act: the pinch, the fingertip, the palm.
const rest = [
  [0, 110], [-40, 80], [-60, 50], [-70, 20], [-80, -5], [-30, 0], [-34, -45], [-37, -75], [-38, -105], [0, -8], [0, -52],
  [0, -90], [0, -120], [26, 0], [30, -45], [30, -75], [30, -98], [52, 15], [56, -22], [60, -45], [60, -60],
];
const change = (points, changes) => points.map((point, i) => changes[i] || point);
const shift = (points, [dx, dy]) => points.map(([x, y, z]) => [x - dx, y - dy, z]);
const folded = Object.fromEntries([5, 9, 13, 17].flatMap((joint) => {
  const [x, y] = rest[joint];
  return [[joint + 1, [x, y - 22, 0]], [joint + 2, [x, y - 6, -18]], [joint + 3, [x, y + 14, -12]]];
}));
const pinched = change(rest, { 4: [-37, -70], 8: [-37, -76] });
const poses = {
  open: shift(rest, [-59, -55]),
  // Fingers at rest: nearly closed, but not holding anything.
  relaxed: shift(change(rest, { 4: [-46, -48], 8: [-37, -96] }), [-41, -72]),
  pinch: shift(pinched, [-37, -73]),
  point: shift(change(rest, { 10: folded[10], 11: folded[11], 12: folded[12], 14: folded[14], 15: folded[15], 16: folded[16] }), rest[8]),
  fist: shift(change(rest, folded), [10, 23]),
  // Halfway to a fist: the fingers are in and the thumb is closing over them.
  closing: shift(change(rest, { ...folded, 4: [-34, -2] }), [10, 23]),
};

export const between = (from, to, steps, pose) =>
  Array.from({ length: steps + 1 }, (_, i) => [
    { pose, x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps },
  ]);
export const hold = (hands, count) => Array.from({ length: count }, () => hands);
export { expect };
