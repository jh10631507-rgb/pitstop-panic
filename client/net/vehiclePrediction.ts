/**
 * 駕駛端車輛預測（D-037）：坐在駕駛座時，本機用與伺服器相同的 shared/vehicle.ts 先跑，
 * 收到快照時以伺服器狀態為準、重播尚未確認的方向盤／油門輸入。
 * 故障造成的性能變化（vehicleMods）以最新快照的零件狀態計算。
 */
import type { SnapCar } from '../../shared/protocol.ts';
import { SIM_DT } from '../../shared/config.ts';
import { createVehicle, copyVehicle, stepVehicle, makeVehicleMods } from '../../shared/vehicle.ts';
import type { VehicleState, VehicleControl } from '../../shared/vehicle.ts';
import { vehicleMods } from '../../shared/parts.ts';
import type { CarParts } from '../../shared/parts.ts';
import type { Road } from '../../shared/road.ts';

const MAX_PENDING = 90;
/** 誤差超過這個距離（公尺）直接以伺服器為準，不平滑 */
const SNAP_DIST = 4;

export interface DriveInput { seq: number; throttle: number; brake: number; steer: number }

export class VehiclePredictor {
  readonly state: VehicleState;
  readonly prev: VehicleState;
  /** 視覺修正偏移（世界座標） */
  corrX = 0; corrY = 0; corrZ = 0;
  lastError = 0;
  corrections = 0;
  active = false;
  private pending: DriveInput[] = [];
  private readonly scratch: VehicleState;
  private readonly ctl: VehicleControl = { mode: 'driver', throttle: 0, brake: 0, steer: 0, mods: makeVehicleMods() };
  private readonly road: Road;

  constructor(road: Road) {
    this.road = road;
    this.state = createVehicle(road, 0);
    this.prev = createVehicle(road, 0);
    this.scratch = createVehicle(road, 0);
  }

  /** 停止預測（離開駕駛座、比賽結束） */
  stop(): void {
    this.active = false;
    this.pending.length = 0;
    this.corrX = this.corrY = this.corrZ = 0;
  }

  private step(st: VehicleState, f: DriveInput): void {
    this.ctl.throttle = f.throttle; this.ctl.brake = f.brake; this.ctl.steer = f.steer;
    stepVehicle(st, this.ctl, this.road, SIM_DT, null);
  }

  /** 每個輸入 tick：已啟動時先在本機跑一步 */
  applyLocal(f: DriveInput): void {
    if (this.active) {
      copyVehicle(this.prev, this.state);
      this.step(this.state, f);
    }
    this.pending.push({ seq: f.seq, throttle: f.throttle, brake: f.brake, steer: f.steer });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
  }

  /** 收到快照：載入伺服器狀態，重播 ack 之後的輸入 */
  reconcile(c: SnapCar, ack: number, parts: CarParts): void {
    vehicleMods(parts, this.ctl.mods!);
    while (this.pending.length && this.pending[0].seq <= ack) this.pending.shift();
    const st = this.scratch;
    st.px = c.px; st.py = c.py; st.pz = c.pz;
    st.qx = c.qx; st.qy = c.qy; st.qz = c.qz; st.qw = c.qw;
    st.vx = c.vx; st.vy = c.vy; st.vz = c.vz;
    st.wx = c.wx; st.wy = c.wy; st.wz = c.wz;
    st.s = c.s; st.steer = c.steer; st.hp = c.hp; st.gLat = c.gLat; st.gLong = c.gLong;
    for (let i = 0; i < 4; i++) { st.comp[i] = c.comp[i]; st.spin[i] = c.spin[i]; }
    // 前進速度由速度與車頭方向推得
    const fx = -2 * (c.qx * c.qz + c.qw * c.qy), fy = -2 * (c.qy * c.qz - c.qw * c.qx), fz = -(1 - 2 * (c.qx * c.qx + c.qy * c.qy));
    st.speed = c.vx * fx + c.vy * fy + c.vz * fz;
    st.impactCooldown = 0;
    for (const f of this.pending) this.step(st, f);
    if (!this.active) {
      copyVehicle(this.state, st);
      copyVehicle(this.prev, st);
      this.active = true;
      return;
    }
    const ex = this.state.px - st.px, ey = this.state.py - st.py, ez = this.state.pz - st.pz;
    const err = Math.hypot(ex, ey, ez);
    this.lastError = err;
    if (err > 1e-3) {
      this.corrections++;
      if (err < SNAP_DIST) { this.corrX += ex; this.corrY += ey; this.corrZ += ez; }
      else { this.corrX = this.corrY = this.corrZ = 0; }
    }
    // prev 跟著平移，避免插值時出現跳動
    this.prev.px += st.px - this.state.px; this.prev.py += st.py - this.state.py; this.prev.pz += st.pz - this.state.pz;
    copyVehicle(this.state, st);
  }

  decayCorrection(dt: number): void {
    const k = Math.exp(-dt * 8);
    this.corrX *= k; this.corrY *= k; this.corrZ *= k;
  }

  get pendingCount(): number {
    return this.pending.length;
  }
}
