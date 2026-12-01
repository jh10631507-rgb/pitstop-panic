/** Phase 3：身分分配與資訊隔離、剪繩、破壞零件、投票、勝負條件 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, startRace } from '../helpers/lobbyHarness.ts';
import type { Harness } from '../helpers/lobbyHarness.ts';
import type { FakeClient } from '../helpers/fakeClient.ts';
import { BTN, PF, ACT } from '../../shared/protocol.ts';
import type { InputFrame, ServerMessage } from '../../shared/protocol.ts';
import { NET, TETHER, PLAYER, IMPOSTOR, VOTE, RACE } from '../../shared/config.ts';
import { TARGETS, TIRE_LOOSE } from '../../shared/parts.ts';
import { placeOnCar } from '../../shared/player.ts';
import type { Room, RoomPlayer } from '../../server/room.ts';

const HZ = NET.SIM_HZ;

function setup() {
  const h = makeHarness();
  const cls = startRace(h);
  const room = [...h.lobby.rooms.values()][0];
  const by = (cl: FakeClient) => room.players.find((p) => p.id === cl.youId)!;
  const imp = cls.find((cl) => by(cl).role === 'impostor')!;
  const crew = cls.filter((cl) => cl !== imp);
  return { h, room, cls, imp, crew, by };
}

function run(h: Harness, n: number, inputs: [FakeClient, (i: number) => Partial<InputFrame>][]): void {
  for (let i = 0; i < n; i++) {
    for (const [cl, fn] of inputs) cl.input(fn(i));
    h.tick();
  }
}

function aim(p: RoomPlayer, t: { x: number; y: number; z: number }): { yaw: number; pitch: number } {
  const m = p.motion;
  const ey = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
  const vx = t.x - m.x, vy = t.y - ey, vz = t.z - m.z;
  return { yaw: Math.atan2(-vx, -vz), pitch: Math.atan2(vy, Math.hypot(vx, vz)) };
}

const fling = (room: Room, p: RoomPlayer) => (room as unknown as { fling(p: RoomPlayer): void }).fling(p);
const skipToSkills = (h: Harness) => h.tick(IMPOSTOR.FIRST_SKILL_SEC * HZ + 2);
const actOf = (cl: FakeClient, id: number) => cl.lastSnap()!.players.find((p) => p.id === id)!.act;

describe('身分與資訊隔離', () => {
  it('3 人局剛好 1 名內鬼；每個人只知道自己的身分', () => {
    const { cls, by, imp } = setup();
    assert.equal(cls.filter((cl) => by(cl).role === 'impostor').length, 1);
    for (const cl of cls) {
      const start = cl.last('start')!;
      assert.equal(start.info.role, by(cl).role);
      assert.equal(start.info.hasImpostor, true);
      if (cl === imp) continue;
      // 車組員收到的所有文字訊息都不能出現「impostor」或內鬼的身分資料
      const text = JSON.stringify(cl.msgs);
      assert.ok(!text.includes('impostor'), 'crew never sees the impostor role');
    }
  });

  it('教學關卡沒有內鬼', () => {
    const h = makeHarness();
    const a = h.client('單人');
    a.send({ t: 'create', tutorial: true });
    const start = a.last('start')!;
    assert.equal(start.info.role, 'none');
    assert.equal(start.info.hasImpostor, false);
  });

  it('正式（非開發）房間：有內鬼時倒數 15 秒身分分配', () => {
    const h = makeHarness(false);
    const a = h.client('甲'); a.send({ t: 'create' });
    const code = a.room!.code;
    const b = h.client('乙'); b.send({ t: 'join', code });
    const c = h.client('丙'); c.send({ t: 'join', code });
    for (const x of [a, b, c]) x.send({ t: 'ready', ready: true });
    a.send({ t: 'start' });
    const info = a.last('start')!.info;
    assert.equal((info.raceTick - info.countdownTick) / HZ, RACE.ROLE_COUNTDOWN_SEC);
  });
});

describe('內鬼技能', () => {
  it('剪繩：車尾按住破壞鍵 1.5 秒；別人看到的是救援；被剪的人不能爬回也不能被救', () => {
    const { h, room, imp, crew, by } = setup();
    const [v, w] = crew;
    skipToSkills(h);
    fling(room, by(v));
    placeOnCar(by(imp).motion, 0.3, 2.1);
    run(h, 5, [[imp, () => ({ buttons: BTN.SABOTAGE })], [v, () => ({})], [w, () => ({})]]);
    assert.equal(actOf(imp, imp.youId), ACT.CUT, 'impostor sees own CUT');
    assert.equal(actOf(w, imp.youId), ACT.RESCUE, 'crew sees RESCUE');
    const seen = w.lastSnap()!.players.find((p) => p.id === imp.youId)!;
    assert.ok(Math.abs(seen.hold - 5 / (TETHER.RESCUE_HOLD_SEC * HZ)) < 0.02, `disguised progress ${seen.hold}`);
    run(h, IMPOSTOR.CUT_HOLD_SEC * HZ, [[imp, () => ({ buttons: BTN.SABOTAGE })], [v, () => ({})], [w, () => ({})]]);
    assert.ok(by(v).ropeCut);
    const cut = w.msgs.find((m): m is Extract<ServerMessage, { t: 'evt' }> => m.t === 'evt' && m.e === 'cut');
    assert.ok(cut && cut.e === 'cut' && cut.id === v.youId);
    assert.ok(!JSON.stringify(cut).includes(String(imp.name)), 'cut event does not name the cutter');
    h.tick(2);
    assert.ok(v.me()!.flags & PF.ROPE_CUT);
    // 連按爬回、隊友救援都沒用
    placeOnCar(by(w).motion, 0.3, 2.1);
    run(h, 3 * HZ, [[v, (i) => ({ buttons: i % 2 ? BTN.CLIMB : 0 })], [w, () => ({ buttons: BTN.INTERACT })], [imp, () => ({})]]);
    assert.ok(by(v).tethered, 'still overboard');
    // 18 秒後重生
    h.tick(TETHER.RESPAWN_CUT_SEC * HZ);
    assert.ok(!by(v).tethered && !by(v).ropeCut);
  });

  it('破壞零件：看著車輪按住 2 秒 → 輪胎鬆動；別人看到的是修理；之後冷卻', () => {
    const { h, room, imp, crew, by } = setup();
    skipToSkills(h);
    const p = by(imp);
    // 站到後車廂、看著右後輪
    placeOnCar(p.motion, 0.5, 1.9);
    const wheel = TARGETS.find((t) => t.kind === 'wheel' && t.index === 3)!;
    const a = aim(p, wheel);
    run(h, 3, [[imp, () => ({ buttons: BTN.SABOTAGE, ...a })], [crew[0], () => ({})], [crew[1], () => ({})]]);
    assert.equal(actOf(imp, imp.youId), ACT.SABOTAGE);
    assert.equal(actOf(crew[0], imp.youId), ACT.REPAIR);
    run(h, IMPOSTOR.SABOTAGE_HOLD_SEC * HZ, [[imp, () => ({ buttons: BTN.SABOTAGE, ...a })], [crew[0], () => ({})], [crew[1], () => ({})]]);
    assert.equal(room.parts.wheels[3] & 7, TIRE_LOOSE);
    h.tick(2);
    assert.ok(imp.lastSnap()!.skillCd > 0, 'cooldown visible to impostor');
    assert.equal(crew[0].lastSnap()!.skillCd, 0, 'crew sees no cooldown');
  });

  it('車組員按破壞鍵沒有作用；內鬼在開賽 20 秒內不能用技能', () => {
    const { h, room, imp, crew, by } = setup();
    const p = by(crew[0]);
    placeOnCar(p.motion, 0.5, 1.9);
    const wheel = TARGETS.find((t) => t.kind === 'wheel' && t.index === 3)!;
    run(h, 3 * HZ, [[crew[0], () => ({ buttons: BTN.SABOTAGE, ...aim(p, wheel) })], [imp, () => ({ buttons: BTN.SABOTAGE })]]);
    assert.equal(room.parts.wheels[3], 0);
    assert.equal(room.director.drone.state, 0, 'impostor cannot call a drone yet');
  });

  it('內鬼在空曠處按破壞鍵：呼叫無人機', () => {
    const { h, room, imp, crew, by } = setup();
    skipToSkills(h);
    const p = by(imp);
    run(h, 2, [[imp, (i) => ({ buttons: i === 1 ? BTN.SABOTAGE : 0, pitch: -1.2 })], [crew[0], () => ({})]]);
    void p;
    assert.notEqual(room.director.drone.state, 0);
  });
});

describe('投票與勝負', () => {
  const toVote = (h: Harness) => h.tick(VOTE.MIN_RACE_SEC * HZ);

  it('開賽 30 秒內不能投票；每人只能發起一次', () => {
    const { h, crew } = setup();
    crew[0].send({ t: 'callVote' });
    assert.deepEqual(crew[0].errors(), ['VOTE_UNAVAILABLE']);
    toVote(h);
    crew[0].send({ t: 'callVote' });
    assert.ok(crew[0].last('meeting'));
    h.tick(VOTE.DURATION_SEC * HZ + 1);
    assert.ok(crew[0].last('verdict'));
    h.tick(VOTE.COOLDOWN_SEC * HZ + 1);
    crew[0].send({ t: 'callVote' });
    assert.equal(crew[0].errors().length, 2);
  });

  it('兩票投出內鬼：車組員獲勝，結算公開身分', () => {
    const { h, imp, crew } = setup();
    toVote(h);
    crew[0].send({ t: 'callVote' });
    crew[0].send({ t: 'vote', target: imp.youId });
    crew[1].send({ t: 'vote', target: imp.youId });
    assert.equal(crew[1].last('ballots')!.voted.length, 2);
    imp.send({ t: 'vote', target: crew[0].youId });
    const r = crew[0].last('results')!.result;
    assert.equal(r.reason, 'caught');
    assert.equal(r.winner, 'crew');
    assert.equal(r.ejected, imp.youId);
    assert.equal(r.players.find((p) => p.id === imp.youId)!.role, 'impostor');
    assert.equal(crew[0].last('verdict')!.ejected, imp.youId);
  });

  it('投出車組員：內鬼獲勝', () => {
    const { h, imp, crew } = setup();
    toVote(h);
    imp.send({ t: 'callVote' });
    imp.send({ t: 'vote', target: crew[0].youId });
    crew[1].send({ t: 'vote', target: crew[0].youId });
    crew[0].send({ t: 'vote', target: 0 });
    const r = imp.last('results')!.result;
    assert.equal(r.reason, 'misvote');
    assert.equal(r.winner, 'impostor');
  });

  it('票數不夠：沒有人被投出，比賽繼續；不能投自己', () => {
    const { h, room, imp, crew } = setup();
    toVote(h);
    crew[0].send({ t: 'callVote' });
    crew[0].send({ t: 'vote', target: crew[0].youId });
    assert.deepEqual(crew[0].errors(), ['BAD_REQUEST']);
    crew[0].send({ t: 'vote', target: imp.youId });
    crew[1].send({ t: 'vote', target: 0 });
    imp.send({ t: 'vote', target: crew[1].youId });
    assert.equal(crew[0].last('verdict')!.ejected, 0);
    assert.equal(room.phase, 'race');
  });

  it('車體被摧毀：內鬼獲勝；抵達終點：車組員獲勝', () => {
    const a = setup();
    a.room.vehicle!.hp = 0;
    a.h.tick(1);
    assert.equal(a.imp.last('results')!.result.winner, 'impostor');
    const b = setup();
    b.room.vehicle!.s = RACE.FINISH_DISTANCE + 1;
    (b.room as unknown as { checkEnd(): void }).checkEnd();
    assert.equal(b.imp.last('results')!.result.winner, 'crew');
  });

  it('內鬼中途離開：車組員獲勝，結算仍列出內鬼', () => {
    const { imp, crew } = setup();
    imp.send({ t: 'leave' });
    const r = crew[0].last('results')!.result;
    assert.equal(r.winner, 'crew');
    assert.equal(r.players.find((p) => p.id === imp.youId)?.role, 'impostor');
  });

  it('倒數中內鬼離開也能正常結算', () => {
    const h = makeHarness();
    const cls = startRace(h, { skipCountdown: false });
    const room = [...h.lobby.rooms.values()][0];
    const imp = cls.find((cl) => room.players.find((p) => p.id === cl.youId)!.role === 'impostor')!;
    const other = cls.find((cl) => cl !== imp)!;
    imp.send({ t: 'leave' });
    assert.equal(other.last('results')!.result.winner, 'crew');
    h.tick(30);
  });
});
