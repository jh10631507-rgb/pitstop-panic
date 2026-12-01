/**
 * 正式版建置：輸出 dist/public（npm start 會讀取）。
 * - 有 esbuild（devDependency）時：打包並壓縮成 main.js 與 worldWorker.js
 * - 沒有 esbuild 時：逐檔去除 TypeScript 型別（Node 內建），改寫 import 副檔名，加上 modulepreload
 * - 所有文字檔預先產生 .br 與 .gz
 */
import { mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync, statSync, copyFileSync, existsSync } from 'node:fs';
import { join, dirname, relative, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import { brotliCompressSync, gzipSync, constants } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'dist', 'public');
const WORKER_TS = '/client/scene/worldWorker.ts';
const WORKER_JS = '/client/scene/worldWorker.js';

function walk(dir: string, exts: string[]): string[] {
  const res: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) res.push(...walk(p, exts));
    else if (exts.includes(extname(p))) res.push(p);
  }
  return res;
}

function write(path: string, data: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

async function tryEsbuild(): Promise<boolean> {
  if (process.env.PITSTOP_NO_ESBUILD === '1') return false;
  let esbuild: typeof import('esbuild');
  try {
    esbuild = await import('esbuild');
  } catch {
    return false;
  }
  const common = { bundle: true, format: 'esm' as const, minify: true, target: 'es2022', legalComments: 'none' as const, sourcemap: false, define: { __PP_TARGET__: '"server"' } };
  await esbuild.build({ ...common, entryPoints: [join(root, 'client', 'main.ts')], outfile: join(out, 'client', 'main.js') });
  await esbuild.build({ ...common, entryPoints: [join(root, 'client', 'scene', 'worldWorker.ts')], outfile: join(out, 'client', 'scene', 'worldWorker.js') });
  const mainPath = join(out, 'client', 'main.js');
  write(mainPath, readFileSync(mainPath, 'utf8').replaceAll(WORKER_TS, WORKER_JS));
  return true;
}

function stripAll(): string[] {
  const modules: string[] = [];
  for (const dir of ['client', 'shared']) {
    for (const file of walk(join(root, dir), ['.ts'])) {
      const rel = relative(root, file).replaceAll('\\', '/');
      let js = stripTypeScriptTypes(readFileSync(file, 'utf8'), { mode: 'strip' });
      js = js.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"]+)\.ts\2/g, '$1$2$3.js$2').replaceAll(WORKER_TS, WORKER_JS);
      const target = join(out, rel.replace(/\.ts$/, '.js'));
      write(target, js);
      if (!rel.endsWith('worldWorker.ts')) modules.push('/' + rel.replace(/\.ts$/, '.js'));
    }
  }
  return modules;
}

function precompress(): { file: string; raw: number; br: number }[] {
  const report: { file: string; raw: number; br: number }[] = [];
  for (const file of walk(out, ['.html', '.js', '.css', '.svg', '.json', '.woff'])) {
    const data = readFileSync(file);
    const br = brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } });
    if (extname(file) !== '.woff') {
      writeFileSync(file + '.br', br);
      writeFileSync(file + '.gz', gzipSync(data, { level: 9 }));
    }
    report.push({ file: relative(out, file), raw: data.length, br: extname(file) === '.woff' ? data.length : br.length });
  }
  return report;
}

async function main(): Promise<void> {
  rmSync(join(root, 'dist'), { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  // 靜態資源
  for (const file of walk(join(root, 'client'), ['.css', '.svg', '.woff', '.woff2', '.png', '.webmanifest'])) {
    const target = join(out, relative(root, file));
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(file, target);
  }
  const bundled = await tryEsbuild();
  const modules = bundled ? ['/client/main.js'] : stripAll();
  let html = readFileSync(join(root, 'client', 'index.html'), 'utf8').replace('/client/main.ts', '/client/main.js');
  const preload = modules.map((m) => `<link rel="modulepreload" href="${m}">`).join('\n  ');
  html = html.replace('<!--MODULEPRELOAD-->', preload);
  write(join(out, 'client', 'index.html'), html);
  if (!existsSync(join(out, 'client', 'main.js'))) throw new Error('build failed: main.js missing');
  const report = precompress();
  const raw = report.reduce((s, r) => s + r.raw, 0);
  const br = report.reduce((s, r) => s + r.br, 0);
  console.log(`建置完成（${bundled ? 'esbuild 打包壓縮' : '逐檔去除型別'}）：${report.length} 個檔案`);
  for (const r of report.sort((a, b) => b.raw - a.raw).slice(0, 8)) console.log(`  ${r.file.padEnd(44)} ${(r.raw / 1024).toFixed(1).padStart(7)} KB → ${(r.br / 1024).toFixed(1).padStart(7)} KB`);
  console.log(`  總計 ${(raw / 1024).toFixed(1)} KB，傳輸（brotli）約 ${(br / 1024).toFixed(1)} KB`);
}

void main();
