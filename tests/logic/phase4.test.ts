/** Phase 4：道路陷阱、無人機、崩塌線（AI 導演），以及取代隨機故障 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { makeHarness, startRace } from '../helpers/lobbyHarness.ts';
import type { FakeClient } from '../helpers/fakeClient.ts';
import { BTN, DRONE_STATE } from '../../shared/protocol.ts';
import type { ServerMessage } from '../../shared/protocol.ts';
import { NET, DRONE, FAULT, TRAPS, RACE, ROAD } from '../../shared/config.ts';
import { generateRoad, roadSample, makeRoadPoint } from '../../shared/road.ts';
import { generateTraps, onTrap } from '../../shared/traps.ts';
import { createVehicle } from '../../shared/vehicle.ts';
import { LAYER_EXTERIOR } from '../../shared/carLayout.ts';
import type { Room } from '../../server/room.ts';

const HZ = NET.SIM_HZ;

function setup(straight = true) {
  const h = makeHarness();
  const cls = startRace(h, { straight });
  const room = [...h.lobby.rooms.values()][0];
  return { h, room, cls };
}

const evts = (cl: FakeClient, e: string) => cl.msgs.filter((m): m is Extract<ServerMessage, { t: 'evt' }> => m.t === 'evt' && m.e === e);

describe('道路陷阱', () => {
  it('由種子決定、可重現；直線測試路沒有陷阱；每個陷阱旁都留得出車道', () => {
    const road = generateRoad(99, { straight: false });
    const a = generateTraps(road), b = generateTraps(generateRoad(99, { straight: false }));
    assert.deepEqual(a, b);
    assert.ok(a.length >= 10, `traps ${a.length}`);
    assert.equal(generateTraps(generateRoad(99, { straight: true })).length, 0);
    for (const t of a) {
      assert.ok(t.s >= TRAPS.FIRST_S && t.s < RACE.FINISH_DISTANCE - TRAPS.FINISH_CLEAR);
      const gapL = (t.lateral - t.halfWidth) + ROAD.HALF_WIDTH;
      const gapR = ROAD.HALF_WIDTH - (t.lateral + t.halfWidth);
      assert.ok(Math.max(gapL, gapR) > TRAPS.CAR_HALF_WIDTH * 2 + 0.6, 'a car-wide gap exists');
    }
    const t = a[0];
    assert.ok(onTrap(t, t.s + 1, t.lateral));
    assert.ok(!onTrap(t, t.s + 1, t.lateral + t.halfWidth + 1.2));
  });

  it('壓到陷阱：伺服器觸發效果並廣播', () => {
    const { h, room, cls } = setup(false);
    const trap = room.director.traps.find((t) => t.kind === 'mud' || t.kind === 'spikes')!;
    // 把車放在陷阱前 4 m、對準陷阱中心，以 15 m/s 前進
    const v = createVehicle(room.road!, trap.s - 4);
    const pt = roadSample(room.road!, trap.s - 4, makeRoadPoint());
    v.px += pt.rx * trap.lateral; v.pz += pt.rz * trap.lateral;
    v.vx = pt.fx * 15; v.vz = pt.fz * 15;
    room.vehicle = v;
    for (let i = 0; i < room.director.traps.length; i++) room.director.trapDone[i] = room.director.traps[i].s < trap.s;
    h.tick(HZ);
    const ev = evts(cls[0], 'trap');
    assert.equal(ev.length, 1);
    assert.ok(ev[0].e === 'trap' && ev[0].kind === trap.kind);
    assert.ok(room.parts.body !== 0 || room.parts.wheels.some((w) => w !== 0), 'fault applied');
  });

  it('隨機機械故障已移除（D-038）', () => {
    assert.equal(FAULT.WEAR_ENABLED, false);
  });
});

describe('無人機', () => {
  it('沒打掉：懸停倒數結束投下炸彈，扣 HP', () => {
    const { h, room, cls } = setup();
    assert.ok(room.debugDrone());
    h.tick(3);
    assert.equal(cls[0].lastSnap()!.drone.state, DRONE_STATE.APPROACH);
    const hp = room.vehicle!.hp;
    h.tick((DRONE.APPROACH_SEC + DRONE.HOVER_SEC) * HZ + 2);
    assert.equal(evts(cls[0], 'drone').filter((e) => e.e === 'drone' && e.state === 'bomb').length, 1);
    assert.ok(room.vehicle!.hp <= hp - DRONE.BOMB_DAMAGE + 0.01);
    assert.equal(room.director.drone.state, DRONE_STATE.NONE);
  });

  it('站在車頂往上看，按互動鍵 3 下打掉', () => {
    const { h, room, cls } = setup();
    const [a] = cls;
    const p = room.players.find((pp) => pp.id === a.youId)!;
    room.debugDrone();
    h.tick(DRONE.APPROACH_SEC * HZ + 2);
    assert.equal(room.director.drone.state, DRONE_STATE.HOVER);
    for (let k = 0; k < DRONE.SWAT_HITS; k++) {
      const m = p.motion;
      m.layer = LAYER_EXTERIOR; m.x = 0; m.y = 2.4; m.z = 0.4; m.crouch = false;
      a.input({ buttons: BTN.INTERACT, pitch: 1.0 });
      h.tick();
      a.input({ buttons: 0, pitch: 1.0 });
      h.tick();
    }
    const down = evts(a, 'drone').find((e) => e.e === 'drone' && e.state === 'down');
    assert.ok(down && down.e === 'drone' && down.by === a.youId);
    assert.equal(room.director.drone.state, DRONE_STATE.FALLING);
  });

  it('在車廂裡打不到', () => {
    const { h, room, cls } = setup();
    room.debugDrone();
    h.tick(DRONE.APPROACH_SEC * HZ + 2);
    for (let k = 0; k < 6; k++) { cls[0].input({ buttons: k % 2 ? 0 : BTN.INTERACT, pitch: 1.2 }); h.tick(); }
    assert.equal(room.director.drone.hits, 0);
  });
});

describe('崩塌線', () => {
  it('直線測試路沒有；正式道路從起點後方追上來，追到就扣血', () => {
    assert.equal(setup().cls[0].lastSnap()!.collapseGap, 65535);
    const { h, room, cls } = setup(false);
    h.tick(2);
    const gap0 = cls[0].lastSnap()!.collapseGap;
    assert.ok(gap0 > 100 && gap0 < 400, `gap ${gap0}`);
    const hp = room.vehicle!.hp;
    (room as Room).director.collapseS = room.vehicle!.s - 0.5;
    h.tick(HZ);
    assert.ok(room.vehicle!.hp < hp - 5, `hp ${room.vehicle!.hp}`);
    assert.ok(evts(cls[0], 'collapse').length >= 1);
  });
});
