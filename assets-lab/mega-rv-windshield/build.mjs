import { build } from 'esbuild';
import { mkdirSync, copyFileSync } from 'node:fs';
mkdirSync('dist', { recursive: true });
await build({ entryPoints: ['viewer/main.ts'], bundle: true, outfile: 'dist/viewer.js', format: 'iife', target: 'es2022', sourcemap: false, logLevel: 'info' });
copyFileSync('viewer/index.html', 'dist/index.html');
