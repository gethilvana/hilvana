import { defineConfig, devices } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const here = (name: string) => fileURLToPath(new URL(name, import.meta.url));
const baseURL = 'http://localhost:4187/';

export default defineConfig({
  testDir: here('.'),
  testMatch: '*.spec.ts',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  retries: 0, // an independent gate must surface flaky results on its first run
  forbidOnly: !!process.env.CI,
  updateSnapshots: "none",
  snapshotPathTemplate: "{testDir}/__screenshots__/{testFilePath}/{arg}{ext}",
  workers: 2,
  outputDir: here('./artifacts/test-results'),
  reporter: [
    ['list'],
    ['json', { outputFile: here('./artifacts/results.json') }],
    ['html', { outputFolder: here('./artifacts/html'), open: 'never' }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    viewport: { width: 1280, height: 900 },
    baseURL,
    locale: 'es-CO',
    timezoneId: 'America/Bogota',
    colorScheme: 'light',
    reducedMotion: 'reduce',
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...(process.env.CHROME_PATH ? { launchOptions: { executablePath: process.env.CHROME_PATH } } : {}),
  },
  webServer: {
    // Production build and real SW, but local origin and no real planner.
    command: 'npm exec -- vite preview --port 4187 --strictPort',
    cwd: here('../packages/web'),
    url: baseURL,
    reuseExistingServer: false,
  },
});
