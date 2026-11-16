import { existsSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig, devices } from '@playwright/test'
import { E2E_PASSWORD, MOCK_PORT, MOCK_TOKEN } from './e2e/mock-postgrest'

/** The garden server under test; it talks to the in-process mock, never the real database. */
const PORT = 8790

// Playwright's own Chromium download can stall. Point PW_CHROMIUM_PATH at any Chromium build,
// or fall back to a headless shell already in the cache; otherwise Playwright uses its own.
const cachedShell = path.join(
  os.homedir(),
  'Library/Caches/ms-playwright/chromium_headless_shell-1194/chrome-mac/headless_shell',
)
const executablePath = process.env.PW_CHROMIUM_PATH || (existsSync(cachedShell) ? cachedShell : undefined)

export default defineConfig({
  testDir: 'e2e',
  // One mock database is shared by every test, so tests run one at a time.
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    launchOptions: {
      executablePath,
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    {
      name: 'phone',
      use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: false },
    },
  ],
  webServer: {
    command: 'npm run build && node dist-server/index.js',
    url: `http://localhost:${PORT}/auth/me`,
    // /auth/me answers 401 until sign-in; any answer means the server is up.
    reuseExistingServer: false,
    timeout: 180_000,
    stdout: 'pipe',
    env: {
      PORT: String(PORT),
      GARDEN_API_URL: `http://127.0.0.1:${MOCK_PORT}`,
      GARDEN_API_TOKEN: MOCK_TOKEN,
      GARDEN_WEB_PASSWORD: E2E_PASSWORD,
      GARDEN_SESSION_SECRET: 'e2e-session-secret-not-for-production',
      GARDEN_DATA_DIR: path.resolve(import.meta.dirname, '../data'),
      GARDEN_SCENE_PATH: path.resolve(import.meta.dirname, '../scan/scene.json'),
    },
  },
})
