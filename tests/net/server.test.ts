import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../helpers/serverProcess.ts';
import type { RunningServer } from '../helpers/serverProcess.ts';
import { WsTestClient, sleep } from '../helpers/wsClient.ts';
import { PF } from '../../shared/protocol.ts';

let srv: RunningServer;

before(async () => { srv = await startServer(); });
after(async () => { await srv.stop(); });

describe('HTTP', () => {
  it('提供 index.html 與即時轉譯的 TypeScript', async () => {
    const html = await fetch(srv.url + '/');
    assert.equal(html.status, 200);
    assert.match(html.headers.get('content-type') ?? '', /text\/html/);
    const ts = await fetch(srv.url + '/shared/math.ts');
    assert.equal(ts.status, 200);
    assert.match(ts.headers.get('content-type') ?? '', /javascript/);
    const body = await ts.text();
    assert.ok(!/interface Vec3/.test(body), 'types stripped');
    assert.ok(/export function v3add/.test(body));
  });

  it('擋住目錄穿越與不存在的路徑', async () => {
    for (const p of ['/../package.json', '/client/../package.json', '/%2e%2e/package.json', '/server/main.ts', '/nope.ts']) {
      const r = await fetch(srv.url + p);
      assert.equal(r.status, 404, p);
    }
  });

  it('健康檢查', async () => {
    const r = await fetch(srv.url + '/healthz');
    const j = await r.json() as { ok: boolean };
    assert.equal(j.ok, true);
  });
});

describe('WebSocket 三人連線（無頭測試客戶端）', () => {
  it('建房、加入、開始、移動、位置同步給另外兩人', async () => {
    const a = new WsTestClient(srv.wsUrl, '甲'), b = new WsTestClient(srv.wsUrl, '乙'), c = new WsTestClient(srv.wsUrl, '丙');
    await Promise.all([a.hello(), b.hello(), c.hello()]);
    a.send({ t: 'create', dev: { straightRoad: true } });
    await a.waitFor((x) => !!x.last('room'));
    const code = a.last('room')!.room.code;
    b.send({ t: 'join', code });
    c.send({ t: 'join', code });
    await a.waitFor((x) => x.last('room')!.room.players.length === 3);
    for (const x of [a, b, c]) x.send({ t: 'ready', ready: true });
    await a.waitFor((x) => x.last('room')!.room.players.every((p) => p.ready));
    a.send({ t: 'start' });
    await Promise.all([a, b, c].map((x) => x.waitFor((y) => !!y.last('start'))));
    // 倒數期間就可以走動
    await a.waitFor((x) => x.snaps.length > 3);
    const startZ = a.playerIn(a.lastSnap(), a.youId)!.z;
    for (let i = 0; i < 30; i++) {
      a.input({ moveY: 1, yaw: Math.PI });
      b.input(); c.input();
      await sleep(1000 / 30);
    }
    await sleep(300);
    const mine = a.playerIn(a.lastSnap(), a.youId)!;
    const bSees = b.playerIn(b.lastSnap(), a.youId)!;
    const cSees = c.playerIn(c.lastSnap(), a.youId)!;
    assert.ok(mine.z - startZ > 1.0, `moved ${mine.z - startZ}`);
    assert.equal(a.lastSnap()!.ack, 30, 'all inputs processed');
    assert.ok(Math.abs(bSees.z - mine.z) < 0.001 && Math.abs(cSees.z - mine.z) < 0.001, 'synced');
    // 量測快照頻寬
    const n0 = b.snaps.length;
    await sleep(2000);
    const rate = (b.snaps.length - n0) / 2;
    assert.ok(rate >= 17 && rate <= 22, `snapshot rate ${rate}/s`);
    // 等到正式比賽
    await a.waitFor((x) => x.last('phase')?.phase === 'race', 8000);
    await sleep(1500);
    const car = a.lastSnap()!.car;
    assert.ok(Math.hypot(car.vx, car.vz) > 3, 'car launched');
    for (const x of [a, b, c]) x.close();
  });

  it('斷線後用憑證重連（真實連線）', async () => {
    const a = new WsTestClient(srv.wsUrl, 'A'), b = new WsTestClient(srv.wsUrl, 'B'), c = new WsTestClient(srv.wsUrl, 'C');
    await Promise.all([a.hello(), b.hello(), c.hello()]);
    a.send({ t: 'create', dev: { straightRoad: true } });
    await a.waitFor((x) => !!x.last('room'));
    const code = a.last('room')!.room.code;
    b.send({ t: 'join', code }); c.send({ t: 'join', code });
    await a.waitFor((x) => x.last('room')!.room.players.length === 3);
    for (const x of [a, b, c]) x.send({ t: 'ready', ready: true });
    await a.waitFor((x) => x.last('room')!.room.players.every((p) => p.ready));
    a.send({ t: 'start' });
    await b.waitFor((x) => x.snaps.length > 2);
    const token = b.token;
    const bId = b.youId;
    b.close();
    await a.waitFor((x) => { const p = x.playerIn(x.lastSnap(), bId); return !!p && (p.flags & PF.CONNECTED) === 0; });
    const b2 = new WsTestClient(srv.wsUrl, 'B');
    await b2.hello(token);
    assert.equal(b2.last('welcome')!.resumed, true);
    await b2.waitFor((x) => !!x.last('start') && x.snaps.length > 2);
    await a.waitFor((x) => { const p = x.playerIn(x.lastSnap(), bId); return !!p && (p.flags & PF.CONNECTED) !== 0; });
    for (const x of [a, b2, c]) x.close();
  });

  it('惡意或錯誤的資料不會讓伺服器崩潰；過大訊息會被斷線', async () => {
    const a = new WsTestClient(srv.wsUrl, 'X');
    await a.hello();
    a.ws.send(new Uint8Array([1, 2, 3]));
    a.ws.send(new Uint8Array(15).fill(255));
    a.ws.send('{"t":"join","code":{"evil":true}}');
    a.ws.send('[1,2,3]');
    await a.waitFor((x) => x.msgs.filter((m) => m.t === 'err').length >= 2);
    a.ws.send('x'.repeat(70 * 1024));
    await a.waitFor((x) => x.closedCode !== -1);
    assert.equal(a.closedCode, 1009);
    const r = await fetch(srv.url + '/healthz');
    assert.equal(r.status, 200, 'server still alive');
  });
});
