/**
 * 自動多視角截圖：npm run mega-rv:shots -- <round> [bg]
 * 輸出 docs/mega-rv/renders/<round>/NN_name.png（1920×1080）與 shots.json（每張的檢查結果）。已存在的輪次資料夾不覆蓋。
 */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dist = join(root, 'dist', 'mega-rv-viewer');
const round = process.argv[2] ?? 'round-test';
const bg = process.argv[3] ?? '';
const outDir = join(root, 'docs', 'mega-rv', 'renders', round);
if (existsSync(outDir) && round !== 'round-test') {
  console.error(`輪次資料夾已存在，拒絕覆蓋：${outDir}`);
  process.exit(2);
}
mkdirSync(outDir, { recursive: true });

const SHOTS: { name: string; s: Record<string, unknown> }[] = [
  { name: 'front', s: { view: 'front' } },
  { name: 'back', s: { view: 'back' } },
  { name: 'left', s: { view: 'left' } },
  { name: 'right', s: { view: 'right' } },
  { name: 'top', s: { view: 'top' } },
  { name: 'bottom', s: { view: 'bottom' } },
  { name: 'front_left45', s: { view: 'front_left45' } },
  { name: 'front_right45', s: { view: 'front_right45' } },
  { name: 'rear_left45', s: { view: 'rear_left45' } },
  { name: 'rear_right45', s: { view: 'rear_right45' } },
  { name: 'interior_front', s: { view: 'interior_front' } },
  { name: 'interior_rear', s: { view: 'interior_rear' } },
  { name: 'roof_deck', s: { view: 'roof_deck', mounts: true } },
  { name: 'arch_closeup', s: { view: 'arch_closeup' } },
  { name: 'body_curve_closeup', s: { view: 'body_curve_closeup' } },
  { name: 'wireframe', s: { view: 'front_right45', mode: 'wire' } },
  { name: 'gray', s: { view: 'front_right45', mode: 'gray' } },
  { name: 'colliders', s: { view: 'front_right45', mode: 'gray', ghost: true, colliders: true } },
  { name: 'mounts', s: { view: 'front_right45', mode: 'gray', mounts: true } },
];

const mime: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.map': 'application/json' };
const server = createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]!;
  const f = join(dist, url === '/' ? 'viewer.html' : url);
  try {
    const b = readFileSync(f);
    res.writeHead(200, { 'content-type': mime[extname(f)] ?? 'application/octet-stream' });
    res.end(b);
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
const port = (server.address() as { port: number }).port;

const browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM ?? '/opt/pw-browsers/chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
const consoleErrors: string[] = [];
page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' && !t.includes('404')) consoleErrors.push(`${m.type()}: ${t}`); if (m.type() === 'warning' && !t.includes('GPU stall')) consoleErrors.push(`${m.type()}: ${t}`); });
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
await page.goto(`http://127.0.0.1:${port}/viewer.html?ui=0${bg ? `&bg=${encodeURIComponent(bg)}` : ''}`);
await page.waitForFunction(() => Boolean((window as unknown as { __viewer?: unknown }).__viewer), null, { timeout: 60000 });
await page.evaluate(() => (window as unknown as { __viewer: { ready(): Promise<boolean> } }).__viewer.ready());

const results: Record<string, unknown>[] = [];
let i = 1;
for (const sh of SHOTS) {
  const meta = (await page.evaluate((s) => (window as unknown as { __viewer: { set(s: unknown): Promise<Record<string, unknown>> } }).__viewer.set(s), sh.s)) as Record<string, unknown>;
  const file = `${String(i).padStart(2, '0')}_${sh.name}.png`;
  await page.screenshot({ path: join(outDir, file) });
  const luma = Number(meta.meanLuma);
  const checks = {
    notBlack: luma > 12 && Number(meta.lumaStd) > 3,
    noGlError: meta.glError === 0,
    noRuntimeError: meta.runtimeErrors === 0,
    contextAlive: meta.webglLost === false,
    canvas1920x1080: Array.isArray(meta.canvas) && meta.canvas[0] === 1920 && meta.canvas[1] === 1080,
  };
  results.push({ file, ...meta, checks });
  console.log(file, JSON.stringify(checks), `tris=${meta.triangles} calls=${meta.drawCalls}`);
  i++;
}
await browser.close();
server.close();
const ok = results.every((r) => Object.values(r.checks as Record<string, boolean>).every(Boolean)) && consoleErrors.length === 0;
writeFileSync(join(outDir, 'shots.json'), JSON.stringify({ round, count: results.length, allChecksPass: ok, consoleErrors, results }, null, 2));
console.log(ok ? `OK ${results.length}/19 shots → ${outDir}` : `CHECK FAILED (見 shots.json) consoleErrors=${consoleErrors.length}`);
if (consoleErrors.length) console.log(consoleErrors.slice(0, 5).join('\n'));
