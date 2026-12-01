import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, startRace } from '../helpers/lobbyHarness.ts';
import { BTN, PF } from '../../shared/protocol.ts';
import { NET, RACE, INTERACT } from '../../shared/config.ts';
import { DRIVER_SEAT } from '../../shared/carLayout.ts';
import { createVehicle, copyVehicle } from '../../shared/vehicle.ts';

describe('大廳', () => {
  it('建立房間產生 5 碼房號，房主是建立者', () => {
    const h = makeHarness();
    const a = h.client('A');
    a.send({ t: 'create' });
    assert.ok(a.room);
    assert.match(a.room!.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{5}$/);
    assert.equal(a.room!.hostId, a.youId);
  });

  it('第 4 人加入被拒絕（每局正好 3 人）', () => {
    const h = makeHarness();
    const a = h.client('A'); a.send({ t: 'create' });
    const code = a.room!.code;
    const b = h.client('B'); b.send({ t: 'join', code });
    const c = h.client('C'); c.send({ t: 'join', code });
    const d = h.client('D'); d.send({ t: 'join', code });
    assert.deepEqual(d.errors(), ['ROOM_FULL']);
    assert.equal(a.room!.players.length, 3);
  });

  it('不存在的房號', () => {
    const h = makeHarness();
    const a = h.client('A');
    a.send({ t: 'join', code: 'ZZZZZ' });
    a.send({ t: 'join', code: 'bad' });
    assert.deepEqual(a.errors(), ['ROOM_NOT_FOUND', 'ROOM_NOT_FOUND']);
  });

  it('角色不可重複，自動分配不同角色', () => {
    const h = makeHarness();
    const a = h.client('A'); a.send({ t: 'create' });
    const b = h.client('B'); b.send({ t: 'join', code: a.room!.code });
    const chars = a.room!.players.map((p) => p.character);
    assert.equal(new Set(chars).size, 2);
    b.send({ t: 'char', character: chars[0] });
    assert.deepEqual(b.errors(), ['CHARACTER_TAKEN']);
  });

  it('只有房主能開始，而且三人都準備好才行', () => {
    const h = makeHarness();
    const a = h.client('A'); a.send({ t: 'create' });
    const code = a.room!.code;
    const b = h.client('B'); b.send({ t: 'join', code });
    a.send({ t: 'start' });
    assert.deepEqual(a.errors(), ['NOT_READY']);
    const c = h.client('C'); c.send({ t: 'join', code });
    for (const x of [a, b, c]) x.send({ t: 'ready', ready: true });
    b.send({ t: 'start' });
    assert.deepEqual(b.errors(), ['NOT_HOST']);
    a.send({ t: 'start' });
    assert.equal(a.room!.phase, 'countdown');
    assert.ok(a.last('start'));
    assert.equal(a.last('start')!.info.youId, a.youId);
    assert.equal(b.last('start')!.info.youId, b.youId);
  });

  it('房主離開時自動轉移給下一位', () => {
    const h = makeHarness();
    const a = h.client('A'); a.send({ t: 'create' });
    const b = h.client('B'); b.send({ t: 'join', code: a.room!.code });
    const c = h.client('C'); c.send({ t: 'join', code: a.room!.code });
    a.send({ t: 'leave' });
    assert.equal(b.room!.hostId, b.youId);
    assert.equal(b.room!.players.length, 2);
    assert.equal(a.room, null);
  });

  it('房主可以踢人，被踢的人收到通知', () => {
    const h = makeHarness();
    const a = h.client('A'); a.send({ t: 'create' });
    const b = h.client('B'); b.send({ t: 'join', code: a.room!.code });
    b.send({ t: 'kick', id: a.youId });
    assert.deepEqual(b.errors(), ['NOT_HOST']);
    a.send({ t: 'kick', id: b.youId });
    assert.equal(b.last('left')!.reason, 'kicked');
    assert.equal(a.room!.players.length, 1);
  });

  it('快速加入：有空房就加入，沒有就建立', () => {
    const h = makeHarness(false);
    const a = h.client('A'); a.send({ t: 'quick' });
    const b = h.client('B'); b.send({ t: 'quick' });
    assert.equal(a.room!.code, b.room!.code);
    assert.equal(h.lobby.rooms.size, 1);
  });

  it('房間閒置 10 分鐘自動關閉', () => {
    const h = makeHarness();
    const a = h.client('A'); a.send({ t: 'create' });
    h.clock.t += 10 * 60 * 1000 + 1000;
    h.tick();
    assert.equal(h.lobby.rooms.size, 0);
    assert.equal(a.last('left')!.reason, 'closed');
  });

  it('正式模式忽略開發選項（直線道路）', () => {
    const h = makeHarness(false);
    const a = h.client('A'); a.send({ t: 'create', dev: { straightRoad: true } });
    const room = [...h.lobby.rooms.values()][0];
    assert.equal(room.straightRoad, false);
  });

  it('格式錯誤的訊息回傳錯誤而不是崩潰', () => {
    const h = makeHarness();
    const a = h.client('A');
    a.handlers.onText('not json');
    a.handlers.onText('{"x":1}');
    a.handlers.onText(JSON.stringify({ t: 'ready', ready: true }));
    assert.deepEqual(a.errors(), ['BAD_REQUEST', 'BAD_REQUEST', 'NOT_IN_ROOM']);
  });
});

describe('比賽流程', () => {
  it('倒數 5 秒後進入比賽，車子自動起步', () => {
    const h = makeHarness();
    const [a] = startRace(h, { skipCountdown: false });
    h.tick(10);
    assert.equal(a.lastSnap()!.phase, 1, 'countdown');
    assert.ok(Math.hypot(a.lastSnap()!.car.vx, a.lastSnap()!.car.vz) < 0.1, 'parked during countdown');
    h.tick(Math.round(RACE.COUNTDOWN_SEC * NET.SIM_HZ));
    assert.equal(a.last('phase')!.phase, 'race');
    h.tick(90);
    const v = a.lastSnap()!.car;
    assert.ok(Math.hypot(v.vx, v.vz) > 5, 'launch autopilot moving');
  });

  it('快照頻率約 20 Hz', () => {
    const h = makeHarness();
    const [a] = startRace(h);
    const before = a.snaps.length;
    h.tick(NET.SIM_HZ * 3);
    const perSec = (a.snaps.length - before) / 3;
    assert.ok(Math.abs(perSec - NET.SNAPSHOT_HZ) <= 1, `snapshots/s = ${perSec}`);
  });

  it('輸入移動會同步給所有玩家，且回報已處理的序號', () => {
    const h = makeHarness();
    const [a, b, c] = startRace(h);
    const start = { ...a.me()! };
    for (let i = 0; i < 20; i++) {
      a.input({ moveY: 1, yaw: Math.PI }); // 面向 +Z（車尾）
      b.input(); c.input();
      h.tick();
    }
    h.tick(2);
    const meA = a.me()!;
    assert.ok(meA.z > start.z + 1, `moved ${meA.z - start.z}`);
    assert.equal(a.lastSnap()!.ack, 20);
    const seenByB = b.lastSnap()!.players.find((p) => p.id === a.youId)!;
    const seenByC = c.lastSnap()!.players.find((p) => p.id === a.youId)!;
    assert.equal(seenByB.z, meA.z);
    assert.equal(seenByC.x, meA.x);
  });

  it('伺服器拒絕重複或過期的輸入序號', () => {
    const h = makeHarness();
    const [a] = startRace(h);
    a.input({ moveY: 1 });
    a.seq = 0;
    a.input({ moveY: 1 }); // seq 1 重複
    const room = [...h.lobby.rooms.values()][0];
    assert.equal(room.inputRejected, 1);
  });

  it('長按互動 1 秒坐上空駕駛座，輕按離座', () => {
    const h = makeHarness();
    const [a, b, c] = startRace(h);
    const need = Math.round(INTERACT.SEAT_HOLD_SEC * NET.SIM_HZ);
    for (let i = 0; i < need - 1; i++) { a.input({ buttons: BTN.INTERACT }); b.input(); c.input(); h.tick(); }
    h.tick(2);
    assert.ok(!(a.me()!.flags & PF.SEATED), 'not yet');
    assert.ok(a.me()!.hold > 0.9);
    a.input({ buttons: BTN.INTERACT }); h.tick(3);
    assert.ok(a.me()!.flags & PF.SEATED, 'seated');
    assert.equal(a.me()!.x, DRIVER_SEAT.x);
    // 駕駛：全油門
    for (let i = 0; i < 60; i++) { a.input({ throttle: 1 }); b.input(); c.input(); h.tick(); }
    const v = a.lastSnap()!.car;
    assert.ok(Math.hypot(v.vx, v.vz) > 12, 'driver accelerates beyond launch speed');
    a.input({ buttons: BTN.EXIT_SEAT }); h.tick(3);
    assert.ok(!(a.me()!.flags & PF.SEATED), 'left seat');
  });

  it('駕駛座有人時其他人不能直接坐（硬搶是 Phase 2）', () => {
    const h = makeHarness();
    const [a, b, c] = startRace(h);
    for (let i = 0; i < 31; i++) { a.input({ buttons: BTN.INTERACT }); b.input({ buttons: BTN.INTERACT }); c.input(); h.tick(); }
    h.tick(2);
    const seated = a.lastSnap()!.players.filter((p) => p.flags & PF.SEATED);
    assert.equal(seated.length, 1);
  });

  it('同一 tick HP 歸零與越過終點：先判定 HP（D-015）', () => {
    const h = makeHarness();
    const [a] = startRace(h);
    const room = [...h.lobby.rooms.values()][0];
    room.vehicle!.hp = 0;
    room.vehicle!.s = RACE.FINISH_DISTANCE + 1;
    h.tick();
    assert.equal(a.last('results')!.result.reason, 'destroyed');
    assert.equal(h.matches.length, 1);
    assert.equal(h.matches[0].seed, 4242);
  });

  it('越過終點 → 抵達結算', () => {
    const h = makeHarness();
    const [a] = startRace(h);
    const room = [...h.lobby.rooms.values()][0];
    copyVehicle(room.vehicle!, createVehicle(room.road!, RACE.FINISH_DISTANCE - 1));
    room.vehicle!.vz = -30; // 直線道路朝 -Z
    h.tick(3);
    assert.equal(a.last('results')!.result.reason, 'finish');
  });

  it('超過 6 分鐘 → 時間到', () => {
    const h = makeHarness();
    const [a] = startRace(h);
    h.tick(RACE.TIME_LIMIT_SEC * NET.SIM_HZ + 2);
    assert.equal(a.last('results')!.result.reason, 'timeout');
  });

  it('結算後三人都按再來一局就直接重開；有人選回大廳則回大廳', () => {
    const h = makeHarness();
    const [a, b, c] = startRace(h);
    const room = [...h.lobby.rooms.values()][0];
    room.vehicle!.hp = 0;
    h.tick();
    a.send({ t: 'again' }); b.send({ t: 'again' });
    assert.equal(room.phase, 'results');
    assert.deepEqual(c.last('votes')!.votes.sort(), [a.youId, b.youId].sort());
    c.send({ t: 'again' });
    assert.equal(room.phase, 'countdown');
    h.tick(200);
    room.vehicle!.hp = 0;
    h.tick();
    b.send({ t: 'tolobby' });
    assert.equal(room.phase, 'lobby');
    assert.ok(a.room!.players.every((p) => !p.ready));
  });

  it('斷線的玩家 60 秒內可用憑證重連並恢復位置', () => {
    const h = makeHarness();
    const [a, b, c] = startRace(h);
    for (let i = 0; i < 15; i++) { b.input({ moveY: 1, yaw: Math.PI }); h.tick(); }
    h.tick(2);
    const before = { ...b.me()! };
    const token = b.token;
    b.disconnect();
    h.tick(30);
    const seenByA = a.lastSnap()!.players.find((p) => p.id === b.youId)!;
    assert.equal(seenByA.flags & PF.CONNECTED, 0, 'shown as disconnected');
    h.clock.t += 30_000;
    // 新連線
    b.msgs = []; b.snaps = [];
    b.connect();
    b.hello(token);
    assert.equal(b.last('welcome')!.resumed, true);
    assert.ok(b.last('start'), 'race info resent');
    b.seq = 0;
    b.input(); h.tick(3);
    const after = b.me()!;
    assert.ok(Math.abs(after.x - before.x) < 0.01 && Math.abs(after.z - before.z) < 0.01, 'position kept');
    assert.ok(after.flags & PF.CONNECTED);
    assert.ok(c.lastSnap());
  });

  it('斷線超過 60 秒被移出房間，比賽繼續', () => {
    const h = makeHarness();
    const [a, b] = startRace(h);
    b.disconnect();
    h.clock.t += (NET.RECONNECT_GRACE_SEC + 1) * 1000;
    h.tick(3);
    assert.equal(a.room!.players.length, 2);
    assert.equal(a.room!.phase, 'race');
  });

  it('斷線的駕駛會離開座位，車子進入無人駕駛減速', () => {
    const h = makeHarness();
    const [a, b, c] = startRace(h);
    for (let i = 0; i < 31; i++) { a.input({ buttons: BTN.INTERACT }); b.input(); c.input(); h.tick(); }
    for (let i = 0; i < 60; i++) { a.input({ throttle: 1 }); h.tick(); }
    a.disconnect();
    h.tick(3);
    const p = b.lastSnap()!.players.find((pp) => pp.id === a.youId)!;
    assert.equal(p.flags & PF.SEATED, 0);
    const v1 = Math.hypot(b.lastSnap()!.car.vx, b.lastSnap()!.car.vz);
    h.tick(30);
    const v2 = Math.hypot(b.lastSnap()!.car.vx, b.lastSnap()!.car.vz);
    assert.ok(v2 < v1 - 1, `coasting ${v1} -> ${v2}`);
  });
});
