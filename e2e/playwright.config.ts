import { defineConfig, devices } from '@playwright/test';

const isCI = !!process.env.CI;
const baseURL = 'http://localhost:5174';
const hardware = !isCI && process.env.SPF_E2E_HARDWARE === '1';

export default defineConfig({
  testDir: 'tests',
  forbidOnly: isCI,
  // SwiftShader shares the runner's CPU with the game servers and both online players.
  workers: isCI ? 1 : '50%',
  timeout: isCI ? 90_000 : 30_000,
  retries: isCI ? 2 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    // Mute the game before it loads so ordinary tests skip downloading and decoding audio.
    storageState: {
      cookies: [],
      origins: [{ origin: baseURL, localStorage: [{ name: 'spf.audio.v1', value: JSON.stringify({ muted: true }) }] }],
    },
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // Keep the desktop layout while SwiftShader draws a quarter as many pixels.
        deviceScaleFactor: hardware ? 1 : 0.5,
        launchOptions: {
          args: hardware ? ['--mute-audio'] : ['--mute-audio', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
        },
      },
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @spf/client dev --port 5174 --strictPort',
      env: { VITE_ALLOW_DEV_SERVERS: 'true', SPF_E2E: 'true' },
      url: baseURL,
      reuseExistingServer: false,
    },
    {
      // A game server of its own, on another port than the one used for play, with short matches.
      command: 'pnpm --filter @spf/server start',
      env: { PORT: '2568', SPF_MATCH_SECONDS: '15' },
      url: 'http://localhost:2568',
      reuseExistingServer: !isCI,
    },
    {
      // Override for the 0/40/100/120 ms control checks. Never reuse a process with a different delay.
      command: 'pnpm --filter @spf/server start',
      env: { PORT: '2569', SPF_MATCH_SECONDS: '15', COLYSEUS_LATENCY: process.env.SPF_E2E_RTT ?? '100' },
      url: 'http://localhost:2569',
      reuseExistingServer: false,
    },
  ],
});
