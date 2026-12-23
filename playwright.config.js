import { defineConfig } from '@playwright/test';

const PORT = 8137;
const graphics = ['--enable-gpu', '--ignore-gpu-blocklist', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 800 },
    channel: 'chromium',
    launchOptions: { args: [...graphics, '--autoplay-policy=no-user-gesture-required'] },
  },
  webServer: { command: `node serve.js ${PORT}`, port: PORT },
});
