// Bundles the MV3 background service worker (ESM) and the content script (classic IIFE).
import { build } from 'esbuild';

const watch = process.argv.includes('--watch');
const common = {
  bundle: true,
  target: 'chrome116',
  legalComments: 'none',
  minify: !watch,
  sourcemap: watch ? 'inline' : false,
  logLevel: 'info',
};

await Promise.all([
  build({ ...common, entryPoints: ['src/background/index.ts'], outfile: 'dist/background.js', format: 'esm' }),
  // Content scripts declared in the manifest cannot be ES modules → IIFE.
  build({ ...common, entryPoints: ['src/content/index.ts'], outfile: 'dist/content.js', format: 'iife' }),
]);
