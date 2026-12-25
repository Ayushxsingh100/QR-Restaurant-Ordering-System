import { defineConfig, devices } from '@playwright/test';

const servers = [
  ['customer-web', 4171],
  ['restaurant-admin', 4172],
  ['kitchen-display', 4173],
  ['founder-admin', 4174],
] as const;

export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 2,
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
    {
      name: 'tablet',
      use: { ...devices['iPad Mini'], defaultBrowserType: 'chromium' },
    },
  ],
  webServer: servers.map(([app, port]) => ({
    command: `pnpm --filter @dineflow/${app} run preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 30_000,
  })),
});
