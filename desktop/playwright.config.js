import { defineConfig } from '@playwright/test'

/**
 * The desktop app end to end: Electron opening the app's local build (../pwa, `npm run build` first) against the
 * mock bot, with a throwaway data folder. The same servers and ports as the app's own end-to-end tests.
 */
export default defineConfig({
  testDir: 'test',
  testMatch: '*.e2e.js',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  workers: 1,
  // Never reuse a server that is already running: it may belong to another checkout (../pwa/playwright.config.ts).
  webServer: [
    { command: 'node ../pwa/scripts/serve-app.mjs 4300', url: 'http://localhost:4300/Beyond-Hedge-Fund/app/', reuseExistingServer: false },
    { command: 'node ../pwa/mock-bot/server.mjs --port 4400 --control --quiet', url: 'http://127.0.0.1:4400/', reuseExistingServer: false },
  ],
})
