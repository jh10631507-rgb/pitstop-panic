// Usage: node shots.mjs <round> [view ...]   -> renders/round_N/*.png + render_log.json
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
const round = process.argv[2] ?? '1';
const only = process.argv.slice(3);
const out = join('renders', `round_${round}`);
if (existsSync(out) && !only.length) { console.error(`${out} exists – evidence is never overwritten. Use a new round number.`); process.exit(2); }
mkdirSync(out, { recursive: true });
const srv = createServer((q, r) => { const p = join('dist', q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); try { r.setHeader('content-type', { '.html': 'text/html', '.js': 'text/javascript' }[extname(p)] ?? 'application/octet-stream'); r.end(readFileSync(p)); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const port = srv.address().port;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const consoleMsgs = []; page.on('console', m => { if (['error', 'warning'].includes(m.type())) consoleMsgs.push(`${m.type()}: ${m.text()}`); }); page.on('pageerror', e => consoleMsgs.push('pageerror: ' + e.message));
await page.goto(`http://localhost:${port}/?auto=1&seed=1337`);
await page.waitForFunction(() => window.__viewer);
const D = [1920, 1080], C = [1024, 1024];
const shots = [
  ['01_front', '01_front', {}, D], ['02_back', '02_back', {}, D], ['03_left', '03_left', {}, D], ['04_right', '04_right', {}, D], ['05_top', '05_top', {}, D],
  ['06_FL45', '06_FL45', {}, D], ['07_FR45', '07_FR45', {}, D], ['08_BL45', '08_BL45', {}, D],
  ['09_edge_thickness_closeup', '09_edge', { seals: false, frames: false }, C], ['10_divider_closeup', '10_divider', {}, C], ['11_seal_closeup', '11_seal', {}, C],
  ['12_install_front', '12_install_front', {}, D], ['13_install_FL45', '13_install_FL45', {}, D],
  ['14_FPV_day', '14_fpv', { night: false }, D], ['15_FPV_night', '14_fpv', { night: true }, D],
  ['16_desktop_material', '16_desktop', {}, D], ['17_mobile_material', '17_mobile', {}, D],
  ['18_wireframe', '18_wire', {}, D], ['19_anchor_mode', '19_anchors', {}, D], ['20_LOD_compare', '20_lod', {}, D],
  // extra evidence (not part of the 20 required)
  ['x_ortho_front', 'o_front', { lod: 0 }, D], ['x_ortho_side', 'o_side', { lod: 0 }, D], ['x_ortho_top', 'o_top', { lod: 0 }, D],
  ['x_zfight_0p5m', 'z_05', {}, [1280, 720]], ['x_zfight_2m', 'z_2', {}, [1280, 720]], ['x_zfight_15m', 'z_15', {}, [1280, 720]],
  ['x_damage_clean', '06_FL45', { damage: 'Clean' }, D], ['x_damage_dirty', '06_FL45', { damage: 'Dirty', dirt: 0.8 }, D], ['x_dirt_0', '06_FL45', { dirt: 0 }, D], ['x_dirt_050', '06_FL45', { dirt: 0.5 }, D], ['x_dirt_100', '06_FL45', { dirt: 1 }, D], ['x_damage_scratched', '06_FL45', { damage: 'Scratched' }, D], ['x_damage_cracked', '06_FL45', { damage: 'Cracked' }, D], ['x_damage_broken', '06_FL45', { damage: 'Broken' }, D],
  ['x_fpv_day_dirty', '14_fpv', { dirt: 0.8 }, D], ['x_mobile_fpv_day', '14_fpv', { quality: 'mobile' }, D], ['x_mobile_fpv_night', '14_fpv', { quality: 'mobile', night: true }, D],
  ['x_gray', '06_FL45', { gray: true }, D], ['x_uv', '06_FL45', { uv: true }, D], ['x_install_back', '02_back', { scene: 'install' }, D], ['x_inside_view_standalone', '02_back', { quality: 'mobile' }, D],
];
const log = { round, shots: [], consoleMsgs };
for (const [name, view, patch, size] of shots) {
  if (only.length && !only.includes(name)) continue;
  const r = await page.evaluate(([v, p, s]) => window.__viewer.show(v, p, s), [view, patch, size]);
  await page.locator('#c').screenshot({ path: join(out, `${name}.png`) });
  log.shots.push({ name, view, patch, size, ...r });
  console.log(name, `tris=${r.windshieldTriangles} lod=${r.lodLevel} glErr=${r.glErrors}`);
}
log.isolated = await page.evaluate(() => window.__viewer.isolatedDrawCalls());
writeFileSync(join(out, 'render_log.json'), JSON.stringify(log, null, 1));
console.log('console msgs:', consoleMsgs.length ? consoleMsgs.slice(0, 10) : 'none');
await browser.close(); srv.close();
