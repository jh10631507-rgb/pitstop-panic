/** AI 隊友（D-044）：2 人也能玩 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness } from '../helpers/lobbyHarness.ts';
import type { Harness } from '../helpers/lobbyHarness.ts';
import type { FakeClient } from '../helpers/fakeClient.ts';
import { NET, RACE, TETHER, VOTE } from '../../shared/config.ts';
import { DRIVER_SEAT } from '../../shared/carLayout.ts';
import { BTN, DRONE_STATE } from '../../shared/protocol.ts';
import { placeOnCar } from '../../shared/player.ts';
import type { Room, RoomPlayer } from '../../server/room.ts';

const HZ = NET.SIM_HZ;

function room2(h: Harness, humans: number, opts: { straight?: boolean } = {}) {
  const a = h.client('甲');
  a.send({ t: 'create', dev: { straightRoad: opts.straight ?? true } });
  const code = a.room!.code;
  const cls: FakeClient[] = [a];
  for (let i = 1; i < humans; i++) { const c = h.client(`人${i}`); c.send({ t: 'join', code }); cls.push(c); }
  for (let i = humans; i < 3; i++) a.send({ t: 'addBot' });
  for (const c of cls) c.send({ t: 'ready', ready: true });
  a.send({ t: 'start' });
  const room = [...h.lobby.rooms.values()][0] as Room;
  return { cls, room, bots: room.players.filter((p) => p.brain) };
}

const toRace = (h: Harness) => h.tick(RACE.COUNTDOWN_SEC * HZ + 2);

describe('AI 隊友', () => {
  it('房主加入 AI 補滿 3 人就能開始；大廳看得到是 AI；非房主不能加', () => {
    const h = makeHarness();
    const a = h.client('甲'); a.send({ t: 'create' });
    const b = h.client('乙'); b.send({ t: 'join', code: a.room!.code });
    b.send({ t: 'addBot' });
    assert.deepEqual(b.errors(), ['NOT_HOST']);
    a.send({ t: 'addBot' });
    const view = a.last('room')!.room;
    assert.equal(view.players.length, 3);
    assert.equal(view.players.filter((p) => p.bot).length, 1);
    assert.ok(view.players.find((p) => p.bot)!.ready);
    a.send({ t: 'ready', ready: true }); b.send({ t: 'ready', ready: true });
    a.send({ t: 'start' });
    assert.ok(a.last('start'));
  });

  it('2 真人＋1 AI：內鬼一定是真人，AI 是車組員', () => {
    const h = makeHarness();
    const { room, bots } = room2(h, 2);
    assert.equal(bots[0].role, 'crew');
    const imp = room.players.find((p) => p.role === 'impostor')!;
    assert.ok(imp && !imp.brain);
  });

  it('1 真人＋2 AI：沒有內鬼，AI 會開車、修車、救人，把車開到終點', () => {
    const h = makeHarness();
    const { cls, room } = room2(h, 1, { straight: false });
    toRace(h);
    assert.equal(room.impostorId, 0);
    h.tick(5 * HZ);
    assert.ok(room.driverId && room.players.find((p) => p.id === room.driverId)!.brain, 'a bot took the wheel');
    let maxSpeed = 0;
    for (let i = 0; i < RACE.TIME_LIMIT_SEC * HZ && room.phase === 'race'; i++) {
      h.tick();
      if (room.vehicle) maxSpeed = Math.max(maxSpeed, room.vehicle.speed);
    }
    const r = cls[0].last('results')!.result;
    console.log(`  AI 開完全程：${r.reason}，${r.timeSec.toFixed(0)} 秒，剩餘車體 ${r.hp.toFixed(0)}，撞護欄 ${r.impacts} 次，最高 ${(maxSpeed * 3.6).toFixed(0)} km/h，AI 修理 ${r.players.filter((p) => p.id !== cls[0].youId).reduce((n, p) => n + p.fixes, 0)} 次`);
    assert.equal(r.reason, 'finish');
  });

  it('AI 會修故障、救被甩飛的真人、打無人機', () => {
    const h = makeHarness();
    const { cls, room } = room2(h, 1);
    toRace(h);
    room.debugFault('hood');
    h.tick(10 * HZ);
    assert.equal(room.parts.body, 0, 'hood fixed by AI');
    const me = room.players.find((p) => p.id === cls[0].youId)!;
    (room as unknown as { fling(p: RoomPlayer): void }).fling(me);
    h.tick(8 * HZ);
    assert.ok(!me.tethered, 'rescued');
    assert.ok(room.players.some((p) => p.brain && p.rescues > 0));
    let downed = false;
    for (let k = 0; k < 6 && !downed; k++) {
      room.debugDrone();
      for (let i = 0; i < 12 * HZ; i++) { h.tick(); if (room.director.drone.state === DRONE_STATE.FALLING) downed = true; }
    }
    assert.ok(downed, 'AI knocks drones down (sometimes misses)');
  });

  it('真人請求讓位，AI 駕駛會讓', () => {
    const h = makeHarness();
    const { cls, room } = room2(h, 1);
    toRace(h);
    h.tick(3 * HZ);
    assert.ok(room.players.find((p) => p.id === room.driverId)?.brain);
    const me = room.players.find((p) => p.id === cls[0].youId)!;
    placeOnCar(me.motion, DRIVER_SEAT.x + 0.55, DRIVER_SEAT.z + 0.3);
    cls[0].input({ buttons: BTN.INTERACT }); h.tick();
    cls[0].input({ buttons: 0 }); h.tick(3);
    assert.equal(room.driverId, me.id);
  });

  it('AI 投票：剪繩時在車尾的人最可疑', () => {
    const h = makeHarness();
    const { cls, room, bots } = room2(h, 2);
    toRace(h);
    const imp = room.players.find((p) => p.role === 'impostor')!;
    const crew = cls.find((c) => c.youId !== imp.id)!;
    const crewP = room.players.find((p) => p.id === crew.youId)!;
    h.tick(20 * HZ);
    (room as unknown as { fling(p: RoomPlayer): void }).fling(crewP);
    placeOnCar(imp.motion, 0.3, TETHER.RESCUE_MIN_Z + 0.1);
    const impCl = cls.find((c) => c.youId === imp.id)!;
    for (let i = 0; i < 2 * HZ; i++) { impCl.input({ buttons: BTN.SABOTAGE }); h.tick(); }
    assert.ok(crewP.ropeCut, 'rope cut');
    h.tick(15 * HZ);
    crew.send({ t: 'callVote' });
    h.tick(2);
    crew.send({ t: 'vote', target: imp.id });
    h.tick(VOTE.DURATION_SEC * HZ + 2);
    const r = crew.last('results')?.result;
    assert.ok(r, `vote resolved (bot suspicion ${[...bots[0].brain!.suspicion]})`);
    assert.equal(r.reason, 'caught');
  });

  it('真人都離開：房間關閉，不會只剩 AI 在跑', () => {
    const h = makeHarness();
    const { cls, room } = room2(h, 1);
    toRace(h);
    cls[0].send({ t: 'leave' });
    assert.ok(room.closed);
  });
});
