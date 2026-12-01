/**
 * 網頁版（不用登入）的連線層：三個 MeshNet 透過本機 MQTT broker（模擬公開 broker，單程延遲 30 ms）連線。
 * Node 沒有 WebRTC，所以這裡全部走 MQTT 備援路徑；WebRTC 路徑在瀏覽器 e2e 測試。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MeshNet } from '../../client/net/meshNet.ts';
import { attachMultiplayer } from '../../client/net/meshRemote.ts';
import { createWebRoomApi } from '../../client/net/webRoom.ts';
import type { WebRoomApi } from '../../client/net/webRoom.ts';
import { startMqttBroker } from '../helpers/mqttBroker.ts';
import { encodeInput, makeInputFrame, makeSnapshot, copySnapshot, INPUT_BYTES } from '../../shared/protocol.ts';
import type { ServerMessage, Snapshot, RoomView } from '../../shared/protocol.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function until(pred: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error(`逾時：${what}`);
    await sleep(25);
  }
}

class Player {
  readonly api: WebRoomApi;
  readonly net: MeshNet;
  room: RoomView | null = null;
  youId = 0;
  started = 0;
  left: string[] = [];
  errors: string[] = [];
  snaps = 0;
  last: Snapshot = makeSnapshot();
  moveY = 0;
  private seq = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(name: string, brokers: string[], ns: string) {
    this.api = createWebRoomApi({ brokers, namespace: ns, webrtc: false });
    this.net = new MeshNet({ dev: false });
    attachMultiplayer(this.net, { api: Promise.resolve(this.api), offAfterMs: 8000 });
    this.net.onMessage = (m: ServerMessage) => {
      if (m.t === 'room') { this.room = m.room; this.youId = m.youId; }
      else if (m.t === 'start') { this.started++; this.startInputs(); }
      else if (m.t === 'left') { this.left.push(m.reason); this.room = null; this.stopInputs(); }
      else if (m.t === 'err') this.errors.push(m.code);
    };
    this.net.onSnapshot = (s) => { this.snaps++; copySnapshot(this.last, s); };
    this.net.connect(name, `uid-${name}`);
  }

  private startInputs(): void {
    this.stopInputs();
    this.seq = 0;
    const f = makeInputFrame();
    const buf = new Uint8Array(INPUT_BYTES);
    this.timer = setInterval(() => {
      f.seq = ++this.seq;
      f.moveY = this.moveY;
      encodeInput(f, buf);
      this.net.sendBinary(buf);
    }, 1000 / 30);
  }

  private stopInputs(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  player(id: number) {
    for (let i = 0; i < this.last.playerCount; i++) if (this.last.players[i].id === id) return this.last.players[i];
    return null;
  }

  close(): void {
    this.stopInputs();
    this.net.close();
    this.api.close();
  }
}

test('網頁版連線（MQTT 備援路徑）：建房、房號加入、快速加入、開賽同步', { timeout: 60_000 }, async () => {
  const broker = await startMqttBroker(30);
  const ns = `ppanic/test/${Date.now().toString(36)}`;
  const A = new Player('A', [broker.url], ns);
  const B = new Player('B', [broker.url], ns);
  const C = new Player('C', [broker.url], ns);
  const all = [A, B, C];
  try {
    await until(() => all.every((p) => p.net.multiplayer === 'ready'), 5000, '連上 broker');
    A.net.send({ t: 'create' });
    await until(() => !!A.room, 3000, 'A 建房');
    const code = A.room!.code;
    B.net.send({ t: 'join', code });
    await until(() => B.room?.code === code && A.room!.players.length === 2, 12_000, 'B 加入');
    C.net.send({ t: 'quick' });
    await until(() => C.room?.code === code && A.room!.players.length === 3, 12_000, 'C 快速加入');
    for (const p of all) p.net.send({ t: 'ready', ready: true });
    await until(() => !!A.room && A.room.players.every((pl) => pl.ready), 6000, '全員準備');
    A.net.send({ t: 'start' });
    await until(() => all.every((p) => p.started === 1), 6000, '開賽');
    const s0 = B.snaps;
    const t0 = Date.now();
    await sleep(2000);
    const rate = ((B.snaps - s0) * 1000) / (Date.now() - t0);
    assert.ok(rate >= 12, `B 每秒收到 ${rate.toFixed(1)} 筆快照`);
    const a0 = { ...A.player(B.youId)! };
    B.moveY = 1;
    await sleep(1500);
    B.moveY = 0;
    await sleep(700);
    const a1 = A.player(B.youId)!;
    const c1 = C.player(B.youId)!;
    const moved = Math.hypot(a1.x - a0.x, a1.z - a0.z);
    assert.ok(moved > 0.8, `A 看到 B 移動 ${moved.toFixed(2)} m`);
    assert.ok(Math.hypot(a1.x - c1.x, a1.z - c1.z) < 0.05, 'A 與 C 看到的 B 位置一致');
    assert.equal(A.net.host.lobby.rooms.get(code)!.inputRejected, 0);
    for (const p of all) assert.equal(p.api.stats.rejects, 0);
    console.log(`  snapshots/s=${rate.toFixed(1)} moved=${moved.toFixed(2)}m broker: ${broker.stats.published} 則發佈、${(broker.stats.bytes / 1024).toFixed(0)} KB 轉發`);
    // B 關掉頁面（不說再見）：主機在逾時後視為斷線，C 繼續
    B.close();
    await until(() => A.room!.players.some((pl) => !pl.connected), 20_000, 'B 斷線被偵測');
  } finally {
    for (const p of all) p.close();
    await broker.close();
    await sleep(100);
  }
});
