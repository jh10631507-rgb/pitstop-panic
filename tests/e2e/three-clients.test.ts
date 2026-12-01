/**
 * Phase 1 過關標準（規格第 17 節）：
 *  - 三個瀏覽器客戶端完成建房、加入、開始、移動，並驗證位置同步
 *  - 每位玩家都能看見另外兩人在車上移動；120 km/h 行駛時不抖動
 *
 * 注意：在沒有 GPU 的環境以軟體繪製，幀率很低；本測試只驗證功能與「相對抖動」，不代表真實幀率。
 */
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, Page } from 'playwright';
import { startServer } from '../helpers/serverProcess.ts';
import type { RunningServer } from '../helpers/serverProcess.ts';
import { launchBrowser } from '../helpers/browser.ts';

let srv: RunningServer;
let browser: Browser;

interface RaceDebug {
  you: number;
  phase: string;
  local: { x: number; y: number; z: number; layer: number; seated: boolean; crouch: boolean };
  remote: { id: number; x: number; y: number; z: number; seated: boolean }[];
  car: { x: number; y: number; z: number; speedKmh: number; s: number; hp: number };
  corrections: number;
  lastError: number;
  snapshots: number;
}

const race = (p: Page) => p.evaluate(() => (window as unknown as { __pp: { race(): unknown } }).__pp.race()) as Promise<RaceDebug>;
const screen = (p: Page) => p.evaluate(() => (window as unknown as { __pp?: { screen(): string } }).__pp?.screen() ?? '');

async function newClient(vp = { width: 480, height: 270 }, mobile = false): Promise<Page> {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw new Error('page error: ' + e.message); });
  return page;
}

async function holdKey(p: Page, key: string, ms: number): Promise<void> {
  await p.keyboard.down(key);
  await p.waitForTimeout(ms);
  await p.keyboard.up(key);
}

before(async () => {
  srv = await startServer();
  browser = await launchBrowser();
});
after(async () => {
  await browser?.close();
  await srv?.stop();
});

describe('三個瀏覽器客戶端（Phase 1 過關標準）', { timeout: 300_000 }, () => {
  it('建房 → 加入 → 準備 → 開始 → 移動同步 → 駕駛到 120 km/h → 不抖動', async () => {
    const a = await newClient();
    const b = await newClient();
    const c = await newClient({ width: 640, height: 360 }, true);

    // ── 建房與加入（真的點按鈕） ──
    await a.goto(`${srv.url}/?test=1&straight=1`);
    await a.locator('.status-dot.is-ok').waitFor({ timeout: 60_000 });
    await a.locator('.menu-item', { hasText: '建立房間' }).click({ timeout: 60_000 });
    await a.waitForFunction(() => (window as unknown as { __pp: { screen(): string } }).__pp.screen() === 'lobby', null, { timeout: 60_000 });
    const code = await a.locator('.lobby .plate').innerText();
    assert.match(code, /^[A-Z2-9]{5}$/);
    for (const p of [b, c]) {
      await p.goto(`${srv.url}/?test=1&room=${code}`);
      await p.waitForFunction(() => (window as unknown as { __pp?: { screen(): string } }).__pp?.screen() === 'lobby', null, { timeout: 60_000 });
    }
    await a.locator('.pitboard:not(.is-empty)').nth(2).waitFor({ timeout: 60_000 });
    assert.equal(await a.locator('.pitboard:not(.is-empty)').count(), 3);
    for (const p of [a, b, c]) await p.locator('.lobby-cta .btn', { hasText: '我準備好了' }).click({ timeout: 60_000 });
    const start = a.locator('.lobby-cta .btn', { hasText: '開始比賽' });
    await assert.doesNotReject(() => a.waitForFunction(() => !(document.querySelector('.lobby-cta .btn-go') as HTMLButtonElement).disabled, null, { timeout: 60_000 }));
    await start.click({ timeout: 60_000 });
    for (const p of [a, b, c]) await p.waitForFunction(() => (window as unknown as { __pp: { screen(): string } }).__pp.screen() === 'game', null, { timeout: 60_000 });
    assert.equal(await c.locator('.touch-controls').isVisible(), true, '手機客戶端顯示觸控操作');

    // 等待三端都收到快照
    for (const p of [a, b, c]) await p.waitForFunction(() => ((window as unknown as { __pp: { race(): { snapshots: number } | null } }).__pp.race()?.snapshots ?? 0) > 5, null, { timeout: 60_000 });
    // ── Phase 3：身分只有自己知道，剛好 1 名內鬼；倒數期間顯示身分卡 ──
    const roles: string[] = [];
    for (const p of [a, b, c]) roles.push(await p.evaluate(() => (window as unknown as { __pp: { race(): { role: string } } }).__pp.race().role));
    console.log(`  身分：${roles.join('、')}`);
    assert.equal(roles.filter((r) => r === 'impostor').length, 1, 'exactly one impostor');
    assert.equal(roles.filter((r) => r === 'crew').length, 2);
    // 身分卡在倒數期間顯示（測試到這裡時通常已經發車，所以檢查內容有畫出來、而且是自己的身分）
    const card = await a.evaluate(() => (document.querySelector('.hud-role .rl-name') as HTMLElement | null)?.textContent ?? '');
    assert.equal(card, roles[0] === 'impostor' ? '內鬼' : '車組員', 'role card shows own role');

    // ── 移動同步：C 往車廂右側走，A、B 看到的 C 位置要與 C 本機一致 ──
    const cBefore = await race(c);
    await c.evaluate(() => (window as unknown as { __pp: { setLook(y: number, p: number): void } }).__pp.setLook(-Math.PI / 2, 0));
    await holdKey(c, 'KeyW', 900);
    await c.waitForTimeout(1200);
    const cNow = await race(c);
    const aSees = (await race(a)).remote.find((r) => r.id === cNow.you)!;
    const bSees = (await race(b)).remote.find((r) => r.id === cNow.you)!;
    const moved = Math.hypot(cNow.local.x - cBefore.local.x, cNow.local.z - cBefore.local.z);
    console.log(`  C 移動 ${moved.toFixed(2)} m；A 看到的誤差 ${Math.hypot(aSees.x - cNow.local.x, aSees.z - cNow.local.z).toFixed(4)} m，B 看到的誤差 ${Math.hypot(bSees.x - cNow.local.x, bSees.z - cNow.local.z).toFixed(4)} m`);
    assert.ok(moved > 0.5, `C moved ${moved}`);
    assert.ok(Math.hypot(aSees.x - cNow.local.x, aSees.z - cNow.local.z) < 0.02, 'A sees C at the same car-local position');
    assert.ok(Math.hypot(bSees.x - cNow.local.x, bSees.z - cNow.local.z) < 0.02, 'B sees C at the same car-local position');

    // ── A 坐上駕駛座（出生點就在駕駛座旁）並全油門 ──
    await a.waitForFunction(() => (window as unknown as { __pp: { race(): { phase: string } } }).__pp.race().phase === 'race', null, { timeout: 60_000 });
    await holdKey(a, 'KeyE', 1600);
    await a.waitForFunction(() => (window as unknown as { __pp: { race(): { local: { seated: boolean } } } }).__pp.race().local.seated, null, { timeout: 30_000 });
    const aId = (await race(a)).you;
    await b.waitForTimeout(400);
    assert.equal((await race(b)).remote.find((r) => r.id === aId)!.seated, true, 'B sees A in the driver seat');
    await a.keyboard.down('KeyW');
    await b.waitForFunction(() => (window as unknown as { __pp: { race(): { car: { speedKmh: number } } } }).__pp.race().car.speedKmh > 117, null, { timeout: 90_000 });
    const speedB = (await race(b)).car.speedKmh;
    console.log(`  B 看到的車速 ${speedB.toFixed(1)} km/h`);

    // ── 抖動量測：在 B 的畫面上追蹤 C（站在車上不動）的名牌螢幕座標 ──
    const cId = (await race(c)).you;
    // B 看向 C（B 在車廂右後方，C 在右側中段）
    await b.evaluate(() => (window as unknown as { __pp: { setLook(y: number, p: number): void } }).__pp.setLook(0.35, -0.25));
    await b.waitForTimeout(400);
    for (const p of [a, c]) await p.evaluate(() => (window as unknown as { __pp: { setRender(on: boolean): void } }).__pp.setRender(false));
    const health0 = await (await fetch(`${srv.url}/healthz`)).json() as { loop: { ticks: number; resyncs: number } };
    await b.evaluate((id) => (window as unknown as { __pp: { startProbe(id: number): void } }).__pp.startProbe(id), cId);
    await b.waitForTimeout(3000);
    const samples = await b.evaluate(() => (window as unknown as { __pp: { stopProbe(): { t: number; x: number; y: number; cx: number; cz: number; rt: number }[] } }).__pp.stopProbe());
    const health1 = await (await fetch(`${srv.url}/healthz`)).json() as { loop: { ticks: number; resyncs: number } };
    await a.keyboard.up('KeyW');
    for (const p of [a, c]) await p.evaluate(() => (window as unknown as { __pp: { setRender(on: boolean): void } }).__pp.setRender(true));
    assert.ok(samples.length >= 8, `enough frames sampled (${samples.length})`);
    const mx = samples.reduce((s, p) => s + p.x, 0) / samples.length;
    const my = samples.reduce((s, p) => s + p.y, 0) / samples.length;
    const maxDev = Math.max(...samples.map((p) => Math.hypot(p.x - mx, p.y - my)));
    // 車輛位移的平滑度：以「渲染時鐘（伺服器時間）」計算每幀速度，檢查插值本身沒有跳格
    const speeds: number[] = [];
    const wall: number[] = [];
    for (let i = 1; i < samples.length; i++) {
      const d = Math.hypot(samples[i].cx - samples[i - 1].cx, samples[i].cz - samples[i - 1].cz);
      const dTick = samples[i].rt - samples[i - 1].rt;
      const dt = (samples[i].t - samples[i - 1].t) / 1000;
      if (dTick > 0) speeds.push(d / (dTick / 30));
      if (dt > 0) wall.push(d / dt);
    }
    const ms = speeds.reduce((s, v) => s + v, 0) / speeds.length;
    const cv = Math.sqrt(speeds.reduce((s, v) => s + (v - ms) ** 2, 0) / speeds.length) / ms;
    const mw = wall.reduce((s, v) => s + v, 0) / wall.length;
    const cvWall = Math.sqrt(wall.reduce((s, v) => s + (v - mw) ** 2, 0) / wall.length) / mw;
    const ticksPerSec = (health1.loop.ticks - health0.loop.ticks) / 3;
    console.log(`  伺服器迴圈：量測期間 ${ticksPerSec.toFixed(1)} tick/s，重新對齊 ${health1.loop.resyncs - health0.loop.resyncs} 次；牆鐘每幀速度變異係數 ${(cvWall * 100).toFixed(1)}%（受測試環境 CPU 影響）`);
    const dts = samples.slice(1).map((p, i) => p.t - samples[i].t);
    const bDbg = await b.evaluate(() => (window as unknown as { __pp: { race(): { delayMs: number; jitterMs: number } } }).__pp.race());
    console.log(`  B 端：幀間隔 ${Math.min(...dts).toFixed(0)}～${Math.max(...dts).toFixed(0)} ms，插值延遲 ${bDbg.delayMs.toFixed(0)} ms，封包晚到 ${bDbg.jitterMs.toFixed(0)} ms；每幀速度（伺服器時間）${(Math.min(...speeds) * 3.6).toFixed(0)}～${(Math.max(...speeds) * 3.6).toFixed(0)} km/h`);
    console.log(`  抖動：${samples.length} 幀，C 的螢幕位置最大偏移 ${maxDev.toFixed(3)} px；車輛每幀速度 ${(ms * 3.6).toFixed(1)} km/h，變異係數 ${(cv * 100).toFixed(2)}%`);
    const perf = await b.evaluate(() => (window as unknown as { __pp: { perf(): { cpu: number[]; draws: number; tris: number; kbps: number; fps: number; scale: number } } }).__pp.perf());
    const cpu = [...perf.cpu].sort((x, y) => x - y);
    console.log(`  B 端每幀 JS 耗時 p50 ${cpu[Math.floor(cpu.length * 0.5)].toFixed(2)} ms／p95 ${cpu[Math.floor(cpu.length * 0.95)].toFixed(2)} ms，draw call ${perf.draws}，三角形 ${(perf.tris / 1000).toFixed(1)}k，下行 ${perf.kbps.toFixed(2)} KB/s（軟體繪製 ${perf.fps.toFixed(0)} fps，不代表真實 GPU）`);
    assert.ok(perf.kbps < 30, `downstream ${perf.kbps} KB/s < 30 KB/s`);
    assert.ok(ms * 3.6 > 110, 'car was at ~120 km/h during the probe');
    assert.ok(maxDev < 1.5, `remote player jitter ${maxDev} px`);
    assert.ok(cv < 0.05, `car motion smoothness CV ${cv}`);

    // ── 駕駛端車輛預測（D-037）：A 在駕駛座時車輛由本機預測 ──
    const aDbg = await a.evaluate(() => (window as unknown as { __pp: { race(): { carPredicted: boolean; carError: number } } }).__pp.race());
    console.log(`  駕駛端車輛預測：${aDbg.carPredicted ? '啟用' : '未啟用'}，最近一次校正誤差 ${aDbg.carError.toFixed(3)} m`);
    assert.ok(aDbg.carPredicted, 'driver uses vehicle prediction');

    // ── Phase 3：B 按 V 發起投票，三人都看到投票面板，都按最後一個選項（跳過）→ 沒有人被投出 ──
    await b.waitForFunction(() => ((window as unknown as { __pp: { race(): { phase: string } } }).__pp.race().phase === 'race'), null, { timeout: 10_000 });
    // 開賽 30 秒後才能投票
    await b.waitForFunction(() => ((window as unknown as { __pp: { race(): { raceTime: number } } }).__pp.race().raceTime ?? 0) > 31, null, { timeout: 40_000 });
    await b.keyboard.press('KeyV');
    for (const p of [a, b, c]) await p.waitForSelector('.vote-panel:not([hidden])', { timeout: 15_000 });
    for (const p of [a, b, c]) await p.keyboard.press('Digit3');
    for (const p of [a, b, c]) await p.waitForSelector('.vote-panel[hidden]', { state: 'attached', timeout: 15_000 });
    assert.equal(await a.evaluate(() => (window as unknown as { __pp: { race(): { phase: string } } }).__pp.race().phase), 'race', 'race continues after a skipped vote');

        // ── 手機直式提示 ──
    await c.setViewportSize({ width: 360, height: 640 });
    await c.waitForTimeout(500);
    assert.equal(await c.locator('.rotate-prompt').isVisible(), true, '直式顯示「請轉為橫向」');
  });
});
