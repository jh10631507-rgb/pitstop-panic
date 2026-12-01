/**
 * artifact 多人連線（presence 傳輸）的整合測試：三個 MeshNet 透過模擬的 room 能力（BroadcastChannel、
 * 40～70 ms 單程延遲、30 Hz 合併送出、4 KiB 上限）連線。A 建房主持、B 用房號加入、C 快速加入，
 * 三人準備後開賽，B 往前走，A 與 C 看到的 B 位置要跟著動；最後 B 離開。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MeshNet } from '../../client/net/meshNet.ts';
import { attachMultiplayer } from '../../client/net/meshRemote.ts';
import type { MeshRemote } from '../../client/net/meshRemote.ts';
import { createMockRoomApi } from '../helpers/mockRoom.ts';
import type { MockRoomApi } from '../helpers/mockRoom.ts';
import { encodeInput, makeInputFrame, makeSnapshot, copySnapshot, INPUT_BYTES } from '../../shared/protocol.ts';
import type { ServerMessage, Snapshot, RoomView } from '../../shared/protocol.ts';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Player {
  readonly name: string;
  readonly api: MockRoomApi;
  readonly net: MeshNet;
  readonly remote: MeshRemote;
  room: RoomView | null = null;
  youId = 0;
  started = 0;
  left: string[] = [];
  errors: string[] = [];
  snaps = 0;
  last: Snapshot = makeSnapshot();
  private seq = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  moveY = 0;

  constructor(name: string, channel: string) {
    this.name = name;
    this.api = createMockRoomApi({ channel, latencyMs: 40, jitterMs: 30 });
    this.net = new MeshNet({ dev: false });
    this.remote = attachMultiplayer(this.net, { api: Promise.resolve(this.api), offAfterMs: 8000 });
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

  playerIn(s: Snapshot, id: number) {
    for (let i = 0; i < s.playerCount; i++) if (s.players[i].id === id) return s.players[i];
    return null;
  }

  close(): void {
    this.stopInputs();
    this.net.close();
    this.api.close();
  }
}

async function until(pred: () => boolean, ms: number, what: string): Promise<void> {
  const end = Date.now() + ms;
  while (!pred()) {
    if (Date.now() > end) throw new Error(`逾時：${what}`);
    await sleep(25);
  }
}

test('artifact 多人連線：建房、房號加入、快速加入、開賽同步、離開', { timeout: 60_000 }, async () => {
  const channel = `mesh-test-${Date.now()}`;
  const A = new Player('A', channel);
  const B = new Player('B', channel);
  const C = new Player('C', channel);
  const all = [A, B, C];
  try {
    await until(() => all.every((p) => p.net.multiplayer === 'ready'), 5000, '多人大廳連線');

    A.net.send({ t: 'create' });
    await until(() => !!A.room, 3000, 'A 建立房間');
    const code = A.room!.code;
    assert.ok(A.net.hostsRoom(code));

    B.net.send({ t: 'join', code });
    await until(() => B.room?.code === code && A.room!.players.length === 2, 10_000, 'B 用房號加入');

    C.net.send({ t: 'quick' });
    await until(() => C.room?.code === code && A.room!.players.length === 3 && B.room!.players.length === 3, 12_000, 'C 快速加入');
    assert.deepEqual(new Set([A.youId, B.youId, C.youId]).size, 3, '三人各有不同的玩家編號');

    for (const p of all) p.net.send({ t: 'ready', ready: true });
    await until(() => !!A.room && A.room.players.every((pl) => pl.ready), 6000, '全員準備');
    A.net.send({ t: 'start' });
    await until(() => all.every((p) => p.started === 1), 6000, '三人都收到開賽');

    // 讓快照流動一陣子，量 B 的快照頻率
    const s0 = B.snaps;
    const t0 = Date.now();
    await sleep(2000);
    const rate = ((B.snaps - s0) * 1000) / (Date.now() - t0);
    assert.ok(rate >= 12, `B 每秒收到 ${rate.toFixed(1)} 筆快照（至少 12）`);

    // B 往前走：A（主機）與 C（另一位遠端）都要看到 B 移動
    const startA = { ...A.playerIn(A.last, B.youId)! };
    const startC = { ...C.playerIn(C.last, B.youId)! };
    B.moveY = 1;
    await sleep(1500);
    B.moveY = 0;
    await sleep(600);
    const endA = A.playerIn(A.last, B.youId)!;
    const endC = C.playerIn(C.last, B.youId)!;
    const movedA = Math.hypot(endA.x - startA.x, endA.z - startA.z);
    const movedC = Math.hypot(endC.x - startC.x, endC.z - startC.z);
    assert.ok(movedA > 0.8, `A 看到 B 移動 ${movedA.toFixed(2)} m`);
    assert.ok(Math.abs(movedA - movedC) < 0.05, `A 與 C 看到的 B 位置一致（${movedA.toFixed(3)} vs ${movedC.toFixed(3)}）`);
    // B 的輸入沒有被主機判定為重複或遺失
    const room = A.net.host.lobby.rooms.get(code)!;
    assert.equal(room.inputRejected, 0, '主機沒有拒絕任何輸入');
    assert.ok(B.last.ack > 60, `B 的輸入確認序號 ${B.last.ack}`);

    // presence 大小與合併
    for (const p of all) {
      assert.equal(p.api.stats.rejects, 0, `${p.name} 沒有超過 presence 上限`);
      assert.ok(p.api.stats.maxBytes <= 4096, `${p.name} presence 最大 ${p.api.stats.maxBytes} B`);
    }

    // B 離開：A 的房間剩 2 人
    B.net.send({ t: 'leave' });
    await until(() => B.left.includes('left') && A.room!.players.length === 2, 8000, 'B 離開');
    assert.deepEqual(B.errors, []);
    assert.deepEqual(C.errors, []);
    console.log(`  snapshots/s=${rate.toFixed(1)} moved=${movedA.toFixed(2)}m maxPresence=${Math.max(...all.map((p) => p.api.stats.maxBytes))}B`);
  } finally {
    for (const p of all) p.close();
    await sleep(200);
  }
});

test('artifact 多人連線：找不到房號、沒有多人連線時回報錯誤', { timeout: 30_000 }, async () => {
  const channel = `mesh-test-missing-${Date.now()}`;
  const A = new Player('A', channel);
  const solo = new MeshNet({ dev: false });
  const errs: string[] = [];
  solo.onMessage = (m) => { if (m.t === 'err') errs.push(m.code); };
  attachMultiplayer(solo, { api: Promise.resolve(null) });
  solo.connect('S', 'uid-S');
  try {
    await until(() => A.net.multiplayer === 'ready', 5000, '多人大廳連線');
    A.net.send({ t: 'join', code: 'ZZZZZ' });
    await until(() => A.errors.includes('ROOM_NOT_FOUND'), 8000, '找不到房號');
    await until(() => solo.multiplayer === 'off', 2000, '沒有 room 能力 → off');
    solo.send({ t: 'quick' });
    await until(() => errs.includes('OFFLINE'), 2000, 'OFFLINE');
    // 教學關卡不需要多人連線
    let started = false;
    solo.onMessage = (m) => { if (m.t === 'start' && m.info.tutorial) started = true; };
    solo.send({ t: 'create', tutorial: true });
    await until(() => started, 2000, '教學關卡開始');
  } finally {
    A.close();
    solo.close();
    await sleep(200);
  }
});
