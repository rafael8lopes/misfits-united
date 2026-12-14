import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

import { MATCHMAKING, OFFICIAL_SERVER } from './src/official-server';

export default defineConfig({
  base: process.env.VITE_BASE_PATH ?? '/',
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
});
