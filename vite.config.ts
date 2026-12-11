import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Vite builds the HTML pages (side panel + file bridge).
// Background service worker and content script are bundled separately by
// scripts/build-scripts.mjs (esbuild) because MV3 content scripts must be classic IIFE scripts.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: './',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: mode === 'development',
    minify: mode !== 'development',
    target: 'chrome116',
    rollupOptions: {
      input: {
        sidepanel: resolve(import.meta.dirname, 'sidepanel.html'),
        bridge: resolve(import.meta.dirname, 'bridge.html'),
      },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
  },
}));
