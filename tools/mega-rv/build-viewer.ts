/** 以 esbuild 打包預覽器到 dist/mega-rv-viewer/。 */
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const out = join(root, 'dist', 'mega-rv-viewer');
mkdirSync(out, { recursive: true });
await build({
  entryPoints: [join(root, 'src/assets/vehicles/mega-rv/viewer/viewer.ts')],
  bundle: true,
  format: 'iife',
  outfile: join(out, 'viewer.js'),
  sourcemap: true,
  target: 'es2022',
  logLevel: 'info',
});
copyFileSync(join(root, 'src/assets/vehicles/mega-rv/viewer/viewer.html'), join(out, 'viewer.html'));
console.log('viewer built:', out);
