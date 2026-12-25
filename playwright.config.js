const { defineConfig, devices } = require('@playwright/test');

const TARGET_URL = process.env.TARGET_URL || 'http://127.0.0.1:4173';
const isLocal = TARGET_URL.startsWith('http://127.0.0.1') || TARGET_URL.startsWith('http://localhost');

module.exports = defineConfig({
  testDir: './tests',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['json', { outputFile: 'test-results/qa-results.json' }]
  ],
  use: {
    baseURL: TARGET_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist'
      ]
    }
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1280, height: 720 }
      }
    },
    {
      name: 'android-portrait',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 412, height: 915 }
      }
    },
    {
      name: 'android-landscape',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 844, height: 390 }
      }
    }
  ],
  webServer: isLocal ? {
    command: 'npx http-server . -p 4173 -c-1 --silent',
    url: 'http://127.0.0.1:4173/index.html',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000
  } : undefined
});
