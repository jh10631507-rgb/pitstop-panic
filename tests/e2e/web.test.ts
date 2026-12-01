/**
 * 網頁版（不用登入）端對端測試：正式的網頁建置（dist/web）＋本機 MQTT broker（模擬公開 broker，單程 30 ms）。
 * 三個獨立的瀏覽器環境（不共用任何儲存）：A 建房、B 輸入房號加入、C 快速加入 → 準備 → 開賽 → 走動同步。
 * 驗證玩家之間建立了 WebRTC 資料通道，遊戲資料主要走 WebRTC 而不是 broker。
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright';
import { launchBrowser } from '../helpers/browser.ts';
import { serveDir } from '../helpers/staticServer.ts';
import { startMqttBroker } from '../helpers/mqttBroker.ts';
import type { TestBroker } from '../helpers/mqttBroker.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let browser: Browser;
let site: Awaited<ReturnType<typeof serveDir>>;
let broker: TestBroker;

type W = Window & {
  __pp: Record<string, (...a: unknown[]) => unknown>;
  __ppWeb: { stats: { dcOpen: number; dcSent: number; dcRecv: number; mqttSent: number; mqttRecv: number; rejects: number; maxBytes: number } };
};
interface RaceDebug {
  you: number;
  phase: string;
  local: { x: number; z: number; seated: boolean };
  remote: { id: number; x: number; z: number }[];
  car: { speedKmh: number };
  snapshots: number;
  delayMs: number;
}
const race = (p: Page) => p.evaluate(() => (window as unknown as W).__pp.race()) as Promise<RaceDebug>;
const waitScreen = (p: Page, s: string) => p.waitForFunction((want) => (window as unknown as Partial<W>).__pp?.screen() === want, s, { timeout: 60_000 });
const stats = (p: Page) => p.evaluate(() => ({ ...(window as unknown as W).__ppWeb.stats }));

before(async () => {
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', join(root, 'tools', 'build-artifact.ts'), '--target=web'], { stdio: 'pipe' });
  site = await serveDir(join(root, 'dist', 'web'));
  broker = await startMqttBroker(30);
  browser = await launchBrowser(['--allow-loopback-in-peer-connection', '--disable-features=WebRtcHideLocalIpsWithMdns']);
});
after(async () => {
  await browser?.close();
  await site?.close();
  await broker?.close();
});

async function openPlayer(): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 480, height: 270 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error('page error: ' + e.message); });
  const port = new URL(broker.url).port;
  await page.goto(`${site.url}#test-broker-${port}`);
  await waitScreen(page, 'menu');
  await page.waitForFunction(() => ((window as unknown as W).__pp.net() as { multiplayer: string }).multiplayer === 'ready', null, { timeout: 30_000 });
  return page;
}

async function holdKey(p: Page, key: string, ms: number): Promise<void> {
  await p.keyboard.down(key);
  await p.waitForTimeout(ms);
  await p.keyboard.up(key);
}

describe('網頁版（不用登入）：MQTT 配對＋WebRTC', { timeout: 300_000 }, () => {
  it('三個獨立瀏覽器：建房、房號加入、快速加入、開賽、WebRTC 同步', async () => {
    const a = await openPlayer();
    const b = await openPlayer();
    const c = await openPlayer();

    await a.locator('.menu-item', { hasText: '建立房間' }).click({ timeout: 60_000 });
    await waitScreen(a, 'lobby');
    const code = await a.evaluate(() => ((window as unknown as W).__pp.room() as { code: string }).code);
    assert.match(await a.evaluate(() => window.location.hash), new RegExp(`join-${code}`));

    // B 用邀請連結的格式打開（#join-房號），會自動加入
    await b.evaluate((cd) => { window.location.hash = `test-join-${cd}`; }, code);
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
    for (const p of [a, b, c]) await p.waitForFunction(() => (((window as unknown as W).__pp.race() as RaceDebug | null)?.snapshots ?? 0) > 20, null, { timeout: 60_000 });

    // WebRTC 通道：兩位遠端玩家都和主機連上
    for (const p of [b, c]) await p.waitForFunction(() => (window as unknown as W).__ppWeb.stats.dcOpen >= 1, null, { timeout: 30_000 });
    const before = { b: await stats(b), c: await stats(c) };

    const bBefore = await race(b);
    await b.evaluate(() => (window as unknown as W).__pp.setLook(0, 0));
    await holdKey(b, 'KeyW', 900);
    await b.waitForTimeout(1500);
    const bNow = await race(b);
    const aSees = (await race(a)).remote.find((r) => r.id === bNow.you)!;
    const cSees = (await race(c)).remote.find((r) => r.id === bNow.you)!;
    const moved = Math.hypot(bNow.local.x - bBefore.local.x, bNow.local.z - bBefore.local.z);
    const errA = Math.hypot(aSees.x - bNow.local.x, aSees.z - bNow.local.z);
    const errC = Math.hypot(cSees.x - bNow.local.x, cSees.z - bNow.local.z);
    assert.ok(moved > 0.5, `B moved ${moved}`);
    assert.ok(errA < 0.02 && errC < 0.02, `A/C 看到的 B 位置誤差 ${errA} / ${errC}`);

    const after = { b: await stats(b), c: await stats(c) };
    const dcShare = (after.b.dcRecv - before.b.dcRecv) / Math.max(1, (after.b.dcRecv - before.b.dcRecv) + (after.b.mqttRecv - before.b.mqttRecv));
    console.log(`  B 移動 ${moved.toFixed(2)} m；誤差 A ${errA.toFixed(4)} m、C ${errC.toFixed(4)} m；B 插值延遲 ${bNow.delayMs.toFixed(0)} ms`);
    console.log(`  B 收到的訊息 ${(dcShare * 100).toFixed(0)}% 走 WebRTC；broker 轉發 ${broker.stats.delivered} 則、${(broker.stats.bytes / 1024).toFixed(0)} KB`);
    assert.ok(dcShare > 0.8, '遊戲資料主要走 WebRTC');
    for (const p of [a, b, c]) {
      const st = await stats(p);
      assert.equal(st.rejects, 0);
      assert.ok(st.maxBytes <= 4096);
    }
  });
});
