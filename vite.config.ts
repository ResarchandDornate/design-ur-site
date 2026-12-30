/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

// Dev only: the app's Refresh button restarts the dev server (fresh module graph).
const restartEndpoint = (): Plugin => ({
  name: 'unityess-restart',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use('/__restart', (req, res) => {
      if (req.method !== 'POST') return void res.writeHead(405).end();
      res.writeHead(204).end();
      setTimeout(() => server.restart(), 50);
    });
  },
});

export default defineConfig({
  plugins: [react(), restartEndpoint()],
  base: './',
  server: { port: 5180, headers: { 'Cache-Control': 'no-store' } },
  build: {
    target: 'es2020',
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        // maplibre in its own chunk; the CommonJS helpers kept out of it so the entry does not pull it in
        manualChunks(id) {
          if (id.includes('commonjsHelpers')) return 'cjs';
          if (id.includes('node_modules/maplibre-gl') && !id.endsWith('.css')) return 'map';
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
