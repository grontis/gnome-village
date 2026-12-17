import { defineConfig, devices } from '@playwright/test';

/** The tests use the production build. E2E_SERVER=dev runs them against the dev server instead. */
const useDevServer = process.env.E2E_SERVER === 'dev';
const PORT = useDevServer ? 4351 : 4319;
const URL = `http://localhost:${PORT}`;

const desktop = { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 768 } };

export default defineConfig({
  testDir: './tests/e2e',
  // Not test-results itself: it is emptied on every run, and screens/ should survive one that stops early.
  outputDir: './test-results/traces',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: { baseURL: URL, trace: 'retain-on-failure' },
  projects: [
    { name: 'chromium', use: desktop, testIgnore: '**/speed.spec.ts' },
    // Waits for the others, because they would slow down what it measures.
    { name: 'speed', use: desktop, testMatch: '**/speed.spec.ts', dependencies: ['chromium'] },
  ],
  webServer: {
    command: useDevServer
      ? `npx vite --port ${PORT} --strictPort`
      : `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    url: URL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
