/**
 * 靜態網站建置（全部相對路徑，index.html 為入口）。伺服器（Lobby/Room）一起打包進 main.js，由建立房間的玩家頁面主持。
 *
 * - claude.ai artifact 版（D-028）：node tools/build-artifact.ts [--url=<artifact 的 claude.ai 網址>] → dist/artifact/
 *   --url 用來產生「複製邀請連結」的網址；沒有的話按鈕改成複製房號。
 * - 網頁版（不用登入，D-033）：node tools/build-artifact.ts --target=web [--brokers=wss://a,wss://b] → dist/web/
 *   可以放在任何靜態網站（GitHub Pages）。
 */
import { mkdirSync, rmSync, readFileSync, writeFileSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

/** 檔案內容雜湊：放進網址當版本號，更新後瀏覽器不會拿到快取的舊檔（GitHub Pages 會快取 10 分鐘） */
function contentHash(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex').slice(0, 10);
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? '';
const target = arg('target') || 'artifact';
if (target !== 'artifact' && target !== 'web') throw new Error(`--target 只能是 artifact 或 web：${target}`);
const out = join(root, 'dist', target);
const urlArg = arg('url');
if (urlArg && !/^https:\/\/[^\s"'<>]+$/.test(urlArg)) throw new Error(`--url 格式不對：${urlArg}`);
/** 公開的免費 MQTT broker（WebSocket over TLS） */
const DEFAULT_BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const brokers = arg('brokers') ? arg('brokers').split(',') : DEFAULT_BROKERS;
for (const b of brokers) if (!/^wss?:\/\/[^\s"'<>]+$/.test(b)) throw new Error(`broker 位址格式不對：${b}`);

function write(path: string, data: string | Buffer): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

async function main(): Promise<void> {
  const esbuild = await import('esbuild');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const common = {
    bundle: true,
    format: 'esm' as const,
    minify: true,
    target: 'es2022',
    legalComments: 'none' as const,
    sourcemap: false,
    define: { __PP_TARGET__: JSON.stringify(target), __PP_ARTIFACT_URL__: JSON.stringify(urlArg), __PP_BROKERS__: JSON.stringify(brokers) },
  };
  await esbuild.build({ ...common, entryPoints: [join(root, 'client', 'main.ts')], outfile: join(out, 'main.js') });
  await esbuild.build({ ...common, entryPoints: [join(root, 'client', 'scene', 'worldWorker.ts')], outfile: join(out, 'worldWorker.js') });
  const mainPath = join(out, 'main.js');
  const main = readFileSync(mainPath, 'utf8');
  if (!main.includes('/client/scene/worldWorker.ts')) throw new Error('worker path not found in bundle');
  const workerVer = contentHash(readFileSync(join(out, 'worldWorker.js')));
  const mainOut = main.replaceAll('/client/scene/worldWorker.ts', `./worldWorker.js?v=${workerVer}`);
  write(mainPath, mainOut);
  const mainVer = contentHash(mainOut);

  // 樣式與字型
  const css = readFileSync(join(root, 'client', 'styles', 'main.css'), 'utf8').replaceAll("url('/client/assets/", "url('assets/");
  if (css.includes('/client/')) throw new Error('main.css still has absolute /client/ paths');
  write(join(out, 'main.css'), css);
  const cssVer = contentHash(css);
  const assets = join(root, 'client', 'assets');
  const copyDir = (from: string, to: string) => {
    for (const name of readdirSync(from)) {
      const p = join(from, name);
      if (statSync(p).isDirectory()) copyDir(p, join(to, name));
      else if (['.woff', '.woff2', '.svg', '.png'].includes(extname(name))) {
        mkdirSync(to, { recursive: true });
        copyFileSync(p, join(to, name));
      }
    }
  };
  copyDir(assets, join(out, 'assets'));

  let html = readFileSync(join(root, 'client', 'index.html'), 'utf8')
    .replaceAll('/client/assets/', 'assets/')
    .replace('/client/styles/main.css', `main.css?v=${cssVer}`)
    .replace('/client/main.ts', `main.js?v=${mainVer}`)
    .replace('<!--MODULEPRELOAD-->', `<link rel="modulepreload" href="main.js?v=${mainVer}">`);
  if (html.includes('/client/')) throw new Error('index.html still has absolute /client/ paths');
  if (target === 'artifact') html = html.replace('<meta name="apple-mobile-web-app-capable" content="yes">\n', '');
  write(join(out, 'index.html'), html);
  // GitHub Pages：不要用 Jekyll 處理
  if (target === 'web') write(join(out, '.nojekyll'), '');

  const files: { file: string; size: number }[] = [];
  const walk = (dir: string, rel = '') => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p, rel + name + '/');
      else files.push({ file: rel + name, size: statSync(p).size });
    }
  };
  walk(out);
  const total = files.reduce((a, f) => a + f.size, 0);
  console.log(`${target} 建置完成：${files.length} 個檔案，共 ${(total / 1024).toFixed(1)} KB${urlArg ? `（邀請網址 ${urlArg}）` : ''}${target === 'web' ? `（broker：${brokers.join('、')}）` : ''}`);
  for (const f of files.sort((a, b) => b.size - a.size)) console.log(`  ${f.file.padEnd(40)} ${(f.size / 1024).toFixed(1).padStart(7)} KB`);
}

void main();
