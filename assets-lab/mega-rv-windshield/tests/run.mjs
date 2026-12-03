// npm test  -> builds, runs node-side + browser-side tests, writes reports/test_report.json. Exit 1 on any failure.
import { chromium } from 'playwright';
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
mkdirSync('dist', { recursive: true }); mkdirSync('reports', { recursive: true });
await build({ entryPoints: ['tests/harness.ts'], bundle: true, outfile: 'dist/tests.js', format: 'iife', target: 'es2022', logLevel: 'error' });
await build({ entryPoints: ['tests/nodehash.ts'], bundle: true, outfile: 'dist/nodehash.mjs', format: 'esm', platform: 'node', logLevel: 'error' });
const nodeHash = execFileSync('node', ['dist/nodehash.mjs'], { encoding: 'utf8' }).trim();
const srv = createServer((q, r) => { const p = q.url.split('?')[0]; try { r.setHeader('content-type', p.endsWith('.js') ? 'text/javascript' : 'text/html'); r.end(p === '/' ? '<!doctype html><link rel="icon" href="data:,"><script src="tests.js"></script>' : readFileSync(join('dist', p))); } catch { r.statusCode = 404; r.end(); } }).listen(0);
const b = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const pg = await b.newPage(); const msgs = []; pg.on('console', m => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|ReadPixels/.test(m.text())) msgs.push(m.text()); }); pg.on('pageerror', e => msgs.push('pageerror ' + e.message));
await pg.goto(`http://localhost:${srv.address().port}/`); await pg.waitForFunction(() => window.__runTests);
const rep = await pg.evaluate(() => window.__runTests(1337));
rep.results.push({ id: 'G_DETERMINISM_CROSS_PROCESS', pass: rep.hash === nodeHash, detail: { browser: rep.hash, node: nodeHash } });
rep.results.push({ id: 'G_BROWSER_CONSOLE_CLEAN', pass: msgs.length === 0, detail: msgs });
await b.close(); srv.close();
writeFileSync('reports/test_report.json', JSON.stringify(rep, null, 1));
let fail = 0; for (const r of rep.results) { if (!r.pass) fail++; console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${r.id}${r.pass ? '' : '  ' + JSON.stringify(r.detail).slice(0, 400)}`); }
console.log(`\n${rep.results.length - fail}/${rep.results.length} passed; tris ${JSON.stringify(rep.tris)}; drawCalls ${JSON.stringify(rep.drawCalls)}`);
process.exit(fail ? 1 : 0);
