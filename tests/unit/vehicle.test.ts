import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { generateRoad, roadSample, makeRoadPoint } from '../../shared/road.ts';
import { createVehicle, stepVehicle, copyVehicle, restCompression } from '../../shared/vehicle.ts';
import type { VehicleControl, VehicleState, VehicleEvents } from '../../shared/vehicle.ts';
import { SIM_DT, VEHICLE, ROAD } from '../../shared/config.ts';
import { qyawPitch, quat } from '../../shared/math.ts';

const straight = generateRoad(1, { straight: true });

function run(st: VehicleState, ctl: VehicleControl, seconds: number, road = straight, ev: VehicleEvents | null = null): void {
  const n = Math.round(seconds / SIM_DT);
  for (let i = 0; i < n; i++) stepVehicle(st, ctl, road, SIM_DT, ev);
}

const kmh = (st: VehicleState) => st.speed * 3.6;
const yawOf = (st: VehicleState) => { const o = { yaw: 0, pitch: 0 }; qyawPitch(quat(st.qx, st.qy, st.qz, st.qw), o); return o.yaw; };

describe('車輛物理', () => {
  it('停車時保持靜止，懸吊穩定在靜止壓縮量', () => {
    const st = createVehicle(straight, 0);
    run(st, { mode: 'parked', throttle: 0, brake: 0, steer: 0 }, 3);
    assert.ok(Math.hypot(st.vx, st.vy, st.vz) < 0.05, `v=${Math.hypot(st.vx, st.vy, st.vz)}`);
    for (const c of st.comp) assert.ok(Math.abs(c - restCompression()) < 0.02, `comp ${c}`);
    const p = roadSample(straight, st.s, makeRoadPoint());
    assert.ok(Math.abs(st.py - p.y) < 0.03, `ride height ${st.py - p.y}`);
  });

  it('全油門：加速度接近 4.5 m/s²，最高 120 km/h', () => {
    const st = createVehicle(straight, 0);
    const ctl: VehicleControl = { mode: 'driver', throttle: 1, brake: 0, steer: 0 };
    run(st, ctl, 1);
    const a1 = st.speed / 1;
    let t = 1, t100 = -1;
    while (t < 40) {
      run(st, ctl, 0.1);
      t += 0.1;
      if (t100 < 0 && kmh(st) >= 100) t100 = t;
    }
    console.log(`  起步 1 秒平均加速度 ${a1.toFixed(2)} m/s²，0→100 km/h ${t100.toFixed(1)} s，40 秒後 ${kmh(st).toFixed(1)} km/h`);
    assert.ok(a1 > 3.8 && a1 < 5.2, `launch accel ${a1}`);
    assert.ok(kmh(st) > 118 && kmh(st) <= 121, `top ${kmh(st)}`);
    assert.ok(Number.isFinite(st.px + st.pz + st.qw));
  });

  it('煞車減速度約 8 m/s²', () => {
    const st = createVehicle(straight, 0);
    run(st, { mode: 'driver', throttle: 1, brake: 0, steer: 0 }, 30);
    const v0 = st.speed;
    run(st, { mode: 'driver', throttle: 0, brake: 1, steer: 0 }, 1.5);
    const decel = (v0 - st.speed) / 1.5;
    console.log(`  煞車減速度 ${decel.toFixed(2)} m/s²`);
    assert.ok(decel > 7 && decel < 9.5, `decel ${decel}`);
  });

  it('無人駕駛以約 1.5 m/s² 減速（含風阻）', () => {
    const st = createVehicle(straight, 0);
    run(st, { mode: 'driver', throttle: 1, brake: 0, steer: 0 }, 6);
    const v0 = st.speed;
    run(st, { mode: 'coast', throttle: 0, brake: 0, steer: 0 }, 2);
    const decel = (v0 - st.speed) / 2;
    console.log(`  無人駕駛減速度 ${decel.toFixed(2)} m/s²（${(v0 * 3.6).toFixed(0)} km/h 起）`);
    assert.ok(decel > 1.4 && decel < 2.3, `coast ${decel}`);
    run(st, { mode: 'coast', throttle: 0, brake: 0, steer: 0 }, 30);
    assert.ok(Math.abs(st.speed) < 0.2, 'eventually stops');
  });

  it('發車自動駕駛加速到約 40 km/h 並保持', () => {
    const st = createVehicle(straight, 0);
    run(st, { mode: 'launch', throttle: 0, brake: 0, steer: 0 }, 12);
    assert.ok(Math.abs(kmh(st) - 40) < 3, `launch ${kmh(st)}`);
    assert.ok(Math.abs(st.lateral) < 0.2, 'stays straight');
  });

  it('方向盤向右 → 車頭往右（heading 減少）', () => {
    const st = createVehicle(straight, 0);
    run(st, { mode: 'driver', throttle: 1, brake: 0, steer: 0 }, 4);
    const y0 = yawOf(st);
    run(st, { mode: 'driver', throttle: 0.3, brake: 0, steer: 1 }, 1);
    assert.ok(yawOf(st) < y0 - 0.1, `yaw ${y0} -> ${yawOf(st)}`);
    assert.ok(st.lateral > 0, 'moved right');
    assert.ok(st.gLat > 0.2, `centripetal accel points right (toward turn center), gLat=${st.gLat}`);
  });

  it('高速時最大轉向角變小（120 km/h 全打方向不會原地打轉）', () => {
    const st = createVehicle(straight, 0);
    run(st, { mode: 'driver', throttle: 1, brake: 0, steer: 0 }, 30);
    const y0 = yawOf(st);
    run(st, { mode: 'driver', throttle: 1, brake: 0, steer: 1 }, 0.5);
    const yawRate = Math.abs(yawOf(st) - y0) / 0.5;
    assert.ok(yawRate < 0.5, `yaw rate ${yawRate}`);
  });

  it('撞護欄：不會穿出、扣 8～15 HP、會減速', () => {
    const st = createVehicle(straight, 0);
    const ev: VehicleEvents = { impacts: [] };
    run(st, { mode: 'driver', throttle: 1, brake: 0, steer: 0 }, 6, straight, ev);
    const v0 = st.speed;
    let maxLat = 0;
    for (let i = 0; i < 90; i++) {
      stepVehicle(st, { mode: 'driver', throttle: 1, brake: 0, steer: i < 30 ? 1 : 0 }, straight, SIM_DT, ev);
      maxLat = Math.max(maxLat, Math.abs(st.lateral));
    }
    assert.ok(ev.impacts.length >= 1, 'impact recorded');
    for (const imp of ev.impacts) assert.ok(imp.damage >= VEHICLE.IMPACT_DAMAGE_MIN && imp.damage <= VEHICLE.IMPACT_DAMAGE_MAX);
    assert.ok(st.hp < VEHICLE.MAX_HP);
    assert.ok(maxLat < ROAD.HALF_WIDTH, `lateral ${maxLat}`);
    assert.ok(st.speed < v0 + 3, 'scraping slows the car');
    console.log(`  撞擊 ${ev.impacts.length} 次，速度 ${ev.impacts.map((e) => e.speed.toFixed(1)).join(', ')} m/s，HP ${st.hp}`);
  });

  it('彎道道路：自動循線駕駛能跑完全程且數值不發散', () => {
    const road = generateRoad(4242);
    const st = createVehicle(road, 0);
    const pt = makeRoadPoint();
    let t = 0;
    while (st.s < 5000 && t < 400) {
      roadSample(road, st.s + 12, pt);
      const dx = pt.x - st.px, dz = pt.z - st.pz;
      const desired = Math.atan2(-dx, -dz);
      let err = desired - yawOf(st);
      while (err > Math.PI) err -= Math.PI * 2;
      while (err < -Math.PI) err += Math.PI * 2;
      const steer = Math.max(-1, Math.min(1, -err * 6));
      stepVehicle(st, { mode: 'driver', throttle: kmh(st) < 100 ? 1 : 0.2, brake: 0, steer }, road, SIM_DT);
      t += SIM_DT;
      assert.ok(Number.isFinite(st.px + st.py + st.pz), 'finite');
    }
    console.log(`  循線跑完 5 km 用時 ${t.toFixed(0)} s，剩餘 HP ${st.hp}`);
    assert.ok(st.s >= 5000, `reached ${st.s}`);
  });

  it('物理可重現（相同輸入 → 相同狀態）', () => {
    const road = generateRoad(8);
    const a = createVehicle(road, 0), b = createVehicle(road, 0);
    const ctl = (i: number): VehicleControl => ({ mode: 'driver', throttle: (i % 50) < 35 ? 1 : 0, brake: (i % 70) > 60 ? 1 : 0, steer: Math.sin(i * 0.05) });
    for (let i = 0; i < 600; i++) stepVehicle(a, ctl(i), road, SIM_DT);
    for (let i = 0; i < 600; i++) stepVehicle(b, ctl(i), road, SIM_DT);
    assert.deepEqual(copyVehicle(createVehicle(road, 0), a), copyVehicle(createVehicle(road, 0), b));
  });
});
