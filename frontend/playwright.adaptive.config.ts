import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: './e2e-adaptive',
  timeout: 30_000,
  reporter: 'line',
  use: { baseURL: 'http://127.0.0.1:5191', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 760 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'], viewport: { width: 320, height: 720 } } },
  ],
  webServer: {
    command: 'VITE_BACKEND=supabase VITE_SUPABASE_URL=https://adaptive-fixture.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_fixture npm run dev -- --host 127.0.0.1 --port 5191 --strictPort',
    url: 'http://127.0.0.1:5191',
    reuseExistingServer: false,
  },
})
