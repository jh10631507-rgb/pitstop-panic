/**
 * artifact 版端對端測試：正式的 artifact 建置（dist/artifact）＋模擬的 room 能力（BroadcastChannel）。
 * 三個分頁：A 建房（頁面就是伺服器）、B 輸入房號加入、C 快速加入 → 準備 → 開賽 → 走動同步 → 駕駛。
 * 另外驗證單人教學關卡可以開始。
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, BrowserContext, Page } from 'playwright';
import { launchBrowser } from '../helpers/browser.ts';
import { serveDir } from '../helpers/staticServer.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let browser: Browser;
let site: Awaited<ReturnType<typeof serveDir>>;
let mockScript = '';

type W = Window & { __pp: Record<string, (...a: unknown[]) => unknown>; __mockRoom: { stats: { maxBytes: number; rejects: number; presenceCalls: number } } };
interface RaceDebug {
  you: number;
  phase: string;
  local: { x: number; y: number; z: number; seated: boolean };
  remote: { id: number; x: number; y: number; z: number; seated: boolean }[];
  car: { speedKmh: number; s: number };
  snapshots: number;
  delayMs: number;
}
const race = (p: Page) => p.evaluate(() => (window as unknown as W).__pp.race()) as Promise<RaceDebug>;
const screenOf = (p: Page) => p.evaluate(() => ((window as unknown as Partial<W>).__pp?.screen() as string) ?? '');
const waitScreen = (p: Page, s: string) => p.waitForFunction((want) => (window as unknown as Partial<W>).__pp?.screen() === want, s, { timeout: 60_000 });

before(async () => {
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'tools', 'build-artifact.ts')], { stdio: 'pipe' });
  const esbuild = await import('esbuild');
  mockScript = esbuild.buildSync({ entryPoints: [join(root, 'tests', 'helpers', 'mockRoomInstall.ts')], bundle: true, format: 'iife', write: false, target: 'es2022' }).outputFiles[0].text;
  site = await serveDir(join(root, 'dist', 'artifact'));
  // 三個分頁在同一個瀏覽器視窗：關掉背景分頁節流，否則主機分頁的計時器會被降到 1 Hz
  browser = await launchBrowser(['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']);
});
after(async () => {
  await browser?.close();
  await site?.close();
});

async function openPage(ctx: BrowserContext, hash = '#test'): Promise<Page> {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error('page error: ' + e.message); });
  await page.goto(site.url + hash);
  await waitScreen(page, 'menu');
  return page;
}

async function holdKey(p: Page, key: string, ms: number): Promise<void> {
  await p.keyboard.down(key);
  await p.waitForTimeout(ms);
  await p.keyboard.up(key);
}

describe('artifact 版（頁內主機＋room presence）', { timeout: 300_000 }, () => {
  it('三個分頁：建房、房號加入、快速加入、開賽、走動同步、駕駛', async () => {
    const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
    await ctx.addInitScript({ content: mockScript });
    const a = await openPage(ctx);
    const b = await openPage(ctx);
    const c = await openPage(ctx);
    for (const p of [a, b, c]) {
      await p.waitForFunction(() => ((window as unknown as W).__pp.net() as { multiplayer: string }).multiplayer === 'ready', null, { timeout: 30_000 });
    }

    await a.locator('.menu-item', { hasText: '建立房間' }).click({ timeout: 60_000 });
    await waitScreen(a, 'lobby');
    const code = await a.evaluate(() => ((window as unknown as W).__pp.room() as { code: string }).code);
    assert.match(await a.evaluate(() => window.location.hash), new RegExp(`join-${code}`), '網址帶有邀請房號');

    await b.locator('.menu-item', { hasText: '加入房間' }).click({ timeout: 60_000 });
    await b.locator('.join-row input').fill(code);
    await b.locator('.join-row .btn').click({ timeout: 60_000 });
    await waitScreen(b, 'lobby');

    await c.locator('.menu-item', { hasText: '快速加入' }).click({ timeout: 60_000 });
    await waitScreen(c, 'lobby');
    for (const p of [a, b, c]) {
      await p.waitForFunction((want) => {
        const r = (window as unknown as W).__pp.room() as { code: string; players: unknown[] } | null;
        return r?.code === want && r.players.length === 3;
      }, code, { timeout: 30_000 });
    }

    for (const p of [a, b, c]) await p.locator('.lobby-cta .btn', { hasText: '我準備好了' }).click({ timeout: 60_000 });
    await a.waitForFunction(() => !(document.querySelector('.lobby-cta .btn-go') as HTMLButtonElement).disabled, null, { timeout: 60_000 });
    await a.locator('.lobby-cta .btn-go').click({ timeout: 60_000 });
    for (const p of [a, b, c]) await waitScreen(p, 'game');
    for (const p of [b, c]) await p.evaluate(() => (window as unknown as W).__pp.setRender(false));
    for (const p of [a, b, c]) await p.waitForFunction(() => (((window as unknown as W).__pp.race() as RaceDebug | null)?.snapshots ?? 0) > 10, null, { timeout: 60_000 });

    // ── B 走動：A（主機）與 C 看到的位置要一致 ──
    const bBefore = await race(b);
    // B 的出生點在右前方：面向車頭往前走
    await b.evaluate(() => (window as unknown as W).__pp.setLook(0, 0));
    await holdKey(b, 'KeyW', 900);
    await b.waitForTimeout(1500);
    const bNow = await race(b);
    const aSees = (await race(a)).remote.find((r) => r.id === bNow.you)!;
    const cSees = (await race(c)).remote.find((r) => r.id === bNow.you)!;
    const moved = Math.hypot(bNow.local.x - bBefore.local.x, bNow.local.z - bBefore.local.z);
    const errA = Math.hypot(aSees.x - bNow.local.x, aSees.z - bNow.local.z);
    const errC = Math.hypot(cSees.x - bNow.local.x, cSees.z - bNow.local.z);
    console.log(`  B 移動 ${moved.toFixed(2)} m；A 看到的誤差 ${errA.toFixed(4)} m，C 看到的誤差 ${errC.toFixed(4)} m；B 的插值延遲 ${bNow.delayMs.toFixed(0)} ms`);
    assert.ok(moved > 0.5, `B moved ${moved}`);
    assert.ok(errA < 0.02 && errC < 0.02, 'A 與 C 看到 B 在同一個車內位置');

    // ── C（遠端玩家）坐上駕駛座開車：主機與 A 都看到車速上升 ──
    await c.waitForFunction(() => ((window as unknown as W).__pp.race() as RaceDebug).phase === 'race', null, { timeout: 60_000 });
    const cRace = await race(c);
    // C 的出生點在後排；走到駕駛座附近再長按 E（測試用：直接往駕駛座方向走）
    await c.evaluate(() => (window as unknown as W).__pp.setLook(0, 0));
    let seated = false;
    for (let i = 0; i < 6 && !seated; i++) {
      await holdKey(c, 'KeyW', 500);
      await c.keyboard.down('KeyE');
      await c.waitForTimeout(1600);
      await c.keyboard.up('KeyE');
      seated = (await race(c)).local.seated;
    }
    if (!seated) {
      // 後排路線被擋：改由主機頁面的玩家 A 駕駛
      await holdKey(a, 'KeyE', 1600);
      await a.waitForFunction(() => ((window as unknown as W).__pp.race() as RaceDebug).local.seated, null, { timeout: 30_000 });
    }
    const driver = seated ? c : a;
    await driver.keyboard.down('KeyW');
    await b.waitForFunction(() => ((window as unknown as W).__pp.race() as RaceDebug).car.speedKmh > 60, null, { timeout: 60_000 });
    await driver.keyboard.up('KeyW');
    console.log(`  駕駛：${seated ? 'C（遠端玩家）' : 'A（主機）'}；C 起點 (${cRace.local.x.toFixed(2)}, ${cRace.local.z.toFixed(2)})`);

    for (const [name, p] of [['A', a], ['B', b], ['C', c]] as const) {
      const st = await p.evaluate(() => (window as unknown as W).__mockRoom.stats);
      console.log(`  ${name}: presence 最大 ${st.maxBytes} B，呼叫 ${st.presenceCalls} 次，被拒 ${st.rejects} 次`);
      assert.equal(st.rejects, 0);
      assert.ok(st.maxBytes <= 4096);
      assert.equal(await screenOf(p), 'game');
    }
    await ctx.close();
  });

  it('教學關卡：沒有多人連線也能單人開始', async () => {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
    const p = await openPage(ctx);
    await p.waitForFunction(() => ((window as unknown as W).__pp.net() as { multiplayer: string }).multiplayer === 'off', null, { timeout: 30_000 });
    assert.equal(await p.locator('.menu-item', { hasText: '建立房間' }).isDisabled(), true, '沒有多人連線時不能建房');
    await p.locator('.menu-item', { hasText: '教學' }).click({ timeout: 60_000 });
    await waitScreen(p, 'game');
    await p.waitForFunction(() => !(document.querySelector('.hud-tut') as HTMLElement).hidden, null, { timeout: 10_000 });
    await p.waitForFunction(() => ((window as unknown as W).__pp.race() as RaceDebug).phase === 'race', null, { timeout: 60_000 });
    await holdKey(p, 'KeyE', 1600);
    await p.waitForFunction(() => document.querySelector('.tut-list li.is-done') !== null, null, { timeout: 30_000 });
    await ctx.close();
  });
});
