import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

import { MATCHMAKING, OFFICIAL_SERVER } from './src/official-server.ts';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
  // Playwright runs a second server. Sharing optimized modules can reload a live
  // game or the first test when the renderer's dependencies change.
  ...(process.env.SPF_E2E === 'true' && { cacheDir: 'node_modules/.vite-e2e' }),
  plugins: [
    react(),
    {
      name: 'official-server-only',
      apply: 'build',
      transformIndexHtml() {
        return [
          {
            tag: 'meta',
            attrs: {
              'http-equiv': 'Content-Security-Policy',
              content: `connect-src 'self' ${MATCHMAKING} ${OFFICIAL_SERVER}`,
            },
            injectTo: 'head-prepend',
          },
        ];
      },
    },
  ],
  server: { port: 5173 },
  test: { setupFiles: ['./src/test-setup.ts'] },
});
