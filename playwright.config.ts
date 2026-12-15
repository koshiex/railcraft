import { defineConfig } from '@playwright/test'
const baseURL = process.env.RAILCRAFT_URL || 'http://127.0.0.1:4319'
export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 60000,
  use: {
    baseURL,
    actionTimeout: 8000,
    browserName: 'chromium',
    channel: process.env.PW_CHANNEL || undefined,
    trace: 'retain-on-failure',
    viewport: { width: 1440, height: 1000 },
  },
  webServer: process.env.RAILCRAFT_URL
    ? undefined
    : {
        command: 'node server/index.js',
        env: { PORT: '4319' },
        url: baseURL + '/api/health',
        timeout: 12000,
      },
})
