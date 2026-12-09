import { defineConfig, devices } from '@playwright/test'

// Layout checks use synthetic API fixtures and never contact a backend/provider.
export default defineConfig({
  testDir: './e2e-layout',
  timeout: 30_000,
  retries: 0,
  reporter: 'line',
  use: { baseURL: 'http://127.0.0.1:5187', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'VITE_BACKEND=legacy npm run dev -- --host 127.0.0.1 --port 5187 --strictPort',
    url: 'http://127.0.0.1:5187',
    reuseExistingServer: false,
  },
})
