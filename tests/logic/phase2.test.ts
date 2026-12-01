/** Phase 2：慣性與甩飛、安全繩、故障與修理、工具、修補包、駕駛權、氮氣（伺服器權威邏輯） */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, startRace } from '../helpers/lobbyHarness.ts';
import type { Harness } from '../helpers/lobbyHarness.ts';
import type { FakeClient } from '../helpers/fakeClient.ts';
import { BTN, PF, ACT } from '../../shared/protocol.ts';
import type { InputFrame } from '../../shared/protocol.ts';
import { NET, TETHER, SEAT, PLAYER, INTERACT, VEHICLE } from '../../shared/config.ts';
import { DRIVER_SEAT, RETURN_POINT, LAYER_EXTERIOR, LAYER_INTERIOR } from '../../shared/carLayout.ts';
import { TARGETS, TOOL_IDS, TIRE_OK, TIRE_LEAK, pickTarget, KITS, HOLDER_RACK } from '../../shared/parts.ts';
import type { Target } from '../../shared/parts.ts';
import { makePlayerMotion, applyInertia, makeInertiaResult, placeOnCar, findGrip } from '../../shared/player.ts';
import { startFault, hasFault } from '../../server/carSystems.ts';
import type { Room, RoomPlayer } from '../../server/room.ts';

const HZ = NET.SIM_HZ;

function setup(): { h: Harness; room: Room; a: FakeClient; b: FakeClient; c: FakeClient; pa: RoomPlayer; pb: RoomPlayer; pc: RoomPlayer } {
  const h = makeHarness();
  const [a, b, c] = startRace(h);
  const room = [...h.lobby.rooms.values()][0];
  const by = (cl: FakeClient) => room.players.find((p) => p.id === cl.youId)!;
  return { h, room, a, b, c, pa: by(a), pb: by(b), pc: by(c) };
}

/** 跑 n 個 tick；每個 tick 每位玩家各送一筆輸入 */
function run(h: Harness, n: number, inputs: [FakeClient, (i: number) => Partial<InputFrame>][]): void {
  for (let i = 0; i < n; i++) {
    for (const [cl, fn] of inputs) cl.input(fn(i));
    h.tick();
  }
}

/** 站在 p 的位置看向目標的 yaw/pitch */
function aim(p: RoomPlayer, t: { x: number; y: number; z: number }): { yaw: number; pitch: number } {
  const m = p.motion;
  const ey = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
  const vx = t.x - m.x, vy = t.y - ey, vz = t.z - m.z;
  return { yaw: Math.atan2(-vx, -vz), pitch: Math.atan2(vy, Math.hypot(vx, vz)) };
}

function target(kind: Target['kind'], index = 0): Target {
  return TARGETS.find((t) => t.kind === kind && t.index === index)!;
}

describe('慣性與抓握（shared/player.ts）', () => {
  it('車頂上側向 1.5 G 會滑到外緣；車廂內有車身擋著不會', () => {
    const roof = makePlayerMotion(0);
    roof.layer = LAYER_EXTERIOR; roof.x = 0; roof.z = 0.4; roof.y = 2.4;
    const r = makeInertiaResult();
    let edge = false;
    for (let i = 0; i < 90 && !edge; i++) edge = applyInertia(roof, 1.5, 0, false, 1 / HZ, r).atEdge;
    assert.ok(edge, `roof player reaches edge (x=${roof.x})`);

    const cabin = makePlayerMotion(0);
    let cabinEdge = false;
    for (let i = 0; i < 90; i++) cabinEdge ||= applyInertia(cabin, 1.5, 0, false, 1 / HZ, r).atEdge;
    assert.ok(!cabinEdge, 'cabin is enclosed');
  });

  it('低於門檻不滑；抓握中 1.2 G 不滑，2 G 才滑', () => {
    const p = makePlayerMotion(0);
    const r = makeInertiaResult();
    assert.ok(!applyInertia(p, 0.6, 0.5, false, 1 / HZ, r).sliding);
    assert.ok(applyInertia(p, 0.9, 0, false, 1 / HZ, r).sliding);
    assert.ok(!applyInertia(p, 1.2, 0, true, 1 / HZ, r).sliding);
    assert.ok(applyInertia(p, 2, 0, true, 1 / HZ, r).sliding);
    p.crouch = true;
    assert.ok(!applyInertia(p, 0.9, 0, false, 1 / HZ, r).sliding, 'crouch raises threshold 30%');
  });

  it('車廂中間抓不到東西，車門旁抓得到', () => {
    const p = makePlayerMotion(0);
    placeOnCar(p, 0, 0.2);
    assert.equal(findGrip(p), -1);
    placeOnCar(p, -0.8, -0.45);
    assert.ok(findGrip(p) >= 0);
  });
});

describe('甩飛與安全繩', () => {
  it('被甩飛：連按 15 次爬回後車廂', () => {
    const { h, room, a, b, c, pa } = setup();
    (room as unknown as { fling(p: RoomPlayer): void }).fling(pa);
    h.tick(3);
    assert.ok(a.me()!.flags & PF.TETHERED);
    assert.equal(a.me()!.act, ACT.CLIMB);
    assert.ok(a.last('evt'));
    run(h, TETHER.CLIMB_PRESSES * 2, [[a, (i) => ({ buttons: i % 2 === 0 ? BTN.CLIMB : 0 })], [b, () => ({})], [c, () => ({})]]);
    h.tick(3);
    assert.ok(!(a.me()!.flags & PF.TETHERED), 'back on car');
    assert.ok(Math.abs(pa.motion.z - RETURN_POINT.z) < 0.3);
  });

  it('隊友在車尾長按 2 秒救回', () => {
    const { h, room, a, b, c, pa, pb } = setup();
    (room as unknown as { fling(p: RoomPlayer): void }).fling(pa);
    placeOnCar(pb.motion, 0.3, 2.1);
    run(h, TETHER.RESCUE_HOLD_SEC * HZ + 2, [[a, () => ({})], [b, () => ({ buttons: BTN.INTERACT })], [c, () => ({})]]);
    h.tick(3);
    assert.ok(!(a.me()!.flags & PF.TETHERED), 'rescued');
  });

  it('12 秒沒回到車上：重生在後座並扣 5 HP', () => {
    const { h, room, a, pa } = setup();
    (room as unknown as { fling(p: RoomPlayer): void }).fling(pa);
    const hp = room.vehicle!.hp;
    h.tick(TETHER.RESPAWN_SEC * HZ + 2);
    assert.ok(!(a.me()!.flags & PF.TETHERED));
    assert.ok(room.vehicle!.hp <= hp - TETHER.RESPAWN_HP_PENALTY + 0.01);
  });

  it('甩飛時手上的工具掉在車上', () => {
    const { room, pa } = setup();
    (room as unknown as { takeTool(p: RoomPlayer, i: number): void }).takeTool(pa, 0);
    assert.equal(room.parts.tools[0].holder, pa.id);
    (room as unknown as { fling(p: RoomPlayer): void }).fling(pa);
    assert.equal(room.parts.tools[0].holder, 255);
  });
});

describe('故障、工具與修理', () => {
  it('慢漏氣沒拿補胎工具修不了；拿了工具長按 F 修好', () => {
    const { h, room, a, b, c, pa } = setup();
    assert.ok(startFault(room, 'leak', 0));
    assert.equal(room.parts.wheels[0] & 7, TIRE_LEAK);
    // 站在車廂左前方看左前輪
    placeOnCar(pa.motion, -0.7, -0.75);
    const wheel = target('wheel', 0);
    const look = aim(pa, wheel);
    const eyeY = pa.motion.y + PLAYER.EYE_HEIGHT;
    assert.equal(pickTarget(pa.motion.x, eyeY, pa.motion.z, look.yaw, look.pitch, INTERACT.PART_RANGE), wheel, 'aim sanity');
    run(h, 60, [[a, () => ({ ...look, buttons: BTN.REPAIR })], [b, () => ({})], [c, () => ({})]]);
    assert.ok(hasFault(room.parts, 'leak', 0), 'no tool, no fix');

    // 到後車廂拿補胎工具
    placeOnCar(pa.motion, 0.55, 1.75);
    const patch = TOOL_IDS.indexOf('patch');
    const slot = target('tool', patch);
    const lookTool = aim(pa, slot);
    run(h, 2, [[a, (i) => ({ ...lookTool, buttons: i === 0 ? BTN.INTERACT : 0 })], [b, () => ({})], [c, () => ({})]]);
    assert.equal(pa.tool, patch);
    assert.equal(room.parts.tools[patch].holder, pa.id);
    h.tick(2);
    assert.equal(a.me()!.tool, patch + 1);

    placeOnCar(pa.motion, -0.7, -0.75);
    run(h, Math.round(1.5 * HZ) + 3, [[a, () => ({ ...look, buttons: BTN.REPAIR })], [b, () => ({})], [c, () => ({})]]);
    assert.equal(room.parts.wheels[0] & 7, TIRE_OK, 'fixed');
    assert.ok(a.msgs.some((m) => m.t === 'evt' && m.e === 'fixed'));
  });

  it('慢漏氣 20 秒沒修會變爆胎；爆胎降低極速', () => {
    const { h, room } = setup();
    startFault(room, 'leak', 1);
    h.tick(20 * HZ + 2);
    assert.ok(hasFault(room.parts, 'flat', 1));
  });

  it('引擎蓋彈開不需要工具；放開修理鍵 3 秒內進度保留', () => {
    const { h, room, a, b, c, pa } = setup();
    startFault(room, 'hood');
    placeOnCar(pa.motion, 0, -0.8);
    const look = aim(pa, target('hood'));
    run(h, 20, [[a, () => ({ ...look, buttons: BTN.REPAIR })], [b, () => ({})], [c, () => ({})]]);
    run(h, 30, [[a, () => ({ ...look })], [b, () => ({})], [c, () => ({})]]);
    assert.ok(hasFault(room.parts, 'hood'));
    run(h, 30, [[a, () => ({ ...look, buttons: BTN.REPAIR })], [b, () => ({})], [c, () => ({})]]);
    assert.ok(!hasFault(room.parts, 'hood'), 'fixed with kept progress (20+26 ticks ≥ 45)');
  });

  it('修補包：長按 2 秒回 20 HP，每局 2 個', () => {
    const { h, room, a, b, c, pa } = setup();
    room.vehicle!.hp = 50;
    placeOnCar(pa.motion, 0, 1.75);
    const look = aim(pa, target('kit'));
    run(h, KITS.HOLD_SEC * HZ + 2, [[a, () => ({ ...look, buttons: BTN.INTERACT })], [b, () => ({})], [c, () => ({})]]);
    assert.ok(Math.abs(room.vehicle!.hp - 70) < 1, `hp ${room.vehicle!.hp}`);
    assert.equal(room.parts.kits, KITS.COUNT - 1);
  });

  it('工具一次只能一個人拿；拿新工具時舊的放回工具箱', () => {
    const { room, pa, pb } = setup();
    const r = room as unknown as { takeTool(p: RoomPlayer, i: number): void };
    r.takeTool(pa, 0);
    r.takeTool(pb, 0);
    assert.equal(room.parts.tools[0].holder, pa.id);
    r.takeTool(pa, 2);
    assert.equal(room.parts.tools[0].holder, HOLDER_RACK);
    assert.equal(pa.tool, 2);
  });
});

describe('駕駛權與氮氣', () => {
  function seatA(h: Harness, a: FakeClient, b: FakeClient, c: FakeClient): void {
    run(h, Math.round(INTERACT.SEAT_HOLD_SEC * HZ) + 1, [[a, () => ({ buttons: BTN.INTERACT })], [b, () => ({})], [c, () => ({})]]);
  }

  it('輕按＝請求讓位；駕駛離座時請求者直接坐上', () => {
    const { h, room, a, b, c, pa, pb } = setup();
    seatA(h, a, b, c);
    assert.equal(room.driverId, pa.id);
    placeOnCar(pb.motion, DRIVER_SEAT.x + 0.55, DRIVER_SEAT.z + 0.3);
    run(h, 3, [[a, () => ({})], [b, () => ({ buttons: BTN.INTERACT })], [c, () => ({})]]);
    run(h, 1, [[a, () => ({})], [b, () => ({})], [c, () => ({})]]);
    assert.equal(room.parts.seatReq, pb.id);
    run(h, 1, [[a, () => ({ buttons: BTN.EXIT_SEAT })], [b, () => ({})], [c, () => ({})]]);
    assert.equal(room.driverId, pb.id);
    assert.ok(pb.motion.seated && !pa.motion.seated);
  });

  it('請求讓位 5 秒沒回應失效', () => {
    const { h, room, a, b, c, pb } = setup();
    seatA(h, a, b, c);
    placeOnCar(pb.motion, DRIVER_SEAT.x + 0.55, DRIVER_SEAT.z + 0.3);
    run(h, 3, [[a, () => ({})], [b, () => ({ buttons: BTN.INTERACT })], [c, () => ({})]]);
    run(h, 1, [[a, () => ({})], [b, () => ({})], [c, () => ({})]]);
    assert.equal(room.parts.seatReq, pb.id);
    h.tick(SEAT.REQUEST_SEC * HZ + 2);
    assert.equal(room.parts.seatReq, 0);
  });

  it('長按 3 秒強行搶奪，之後 20 秒冷卻', () => {
    const { h, room, a, b, c, pa, pb } = setup();
    seatA(h, a, b, c);
    placeOnCar(pb.motion, DRIVER_SEAT.x + 0.55, DRIVER_SEAT.z + 0.3);
    const ticks = Math.round((SEAT.TAP_MAX_SEC + SEAT.GRAB_HOLD_SEC) * HZ) + 2;
    run(h, ticks, [[a, () => ({ throttle: 1 })], [b, () => ({ buttons: BTN.INTERACT })], [c, () => ({})]]);
    assert.equal(room.driverId, pb.id, 'grabbed');
    assert.ok(!pa.motion.seated);
    assert.ok(a.msgs.some((m) => m.t === 'evt' && m.e === 'grab'));
    assert.ok(pb.grabCooldownUntil > room.tick + 19 * HZ);
  });

  it('氮氣：3 次，每次 2.5 秒，提高極速', () => {
    const { h, room, a, b, c } = setup();
    seatA(h, a, b, c);
    run(h, 1, [[a, () => ({ throttle: 1, buttons: BTN.NITRO })], [b, () => ({})], [c, () => ({})]]);
    assert.equal(room.parts.nitro, 2);
    assert.ok(room.parts.nitroActive);
    run(h, 3 * HZ, [[a, () => ({ throttle: 1 })], [b, () => ({})], [c, () => ({})]]);
    assert.ok(!room.parts.nitroActive);
    assert.ok(VEHICLE.NITRO_TOP_SPEED_KMH > VEHICLE.TOP_SPEED_KMH);
  });
});

describe('快照帶出零件狀態', () => {
  it('故障、修補包、工具持有者都在快照裡', () => {
    const { h, room, a } = setup();
    startFault(room, 'mud');
    (room as unknown as { takeTool(p: RoomPlayer, i: number): void }).takeTool(room.players[1], 4);
    h.tick(3);
    const pt = a.lastSnap()!.car.parts;
    assert.ok(pt.body & 2);
    assert.equal(pt.kits, KITS.COUNT);
    assert.equal(pt.nitro, 3);
    assert.equal(pt.tools[4].holder, room.players[1].id);
    void LAYER_INTERIOR;
  });
});
