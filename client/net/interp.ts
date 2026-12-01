/**
 * 快照緩衝與插值：其他玩家與車輛以「伺服器時間 − 100 ms」顯示（規格第 02 節）。
 * 伺服器時鐘以 tick 估計，偏向最短延遲，渲染端每幀都能取得平滑的時間。
 */
import type { Snapshot, SnapPlayer } from '../../shared/protocol.ts';
import { copySnapshot, makeSnapshot } from '../../shared/protocol.ts';
import { NET } from '../../shared/config.ts';
import { angleDelta } from '../../shared/math.ts';

const CAP = 32;
const TICK_PER_MS = NET.SIM_HZ / 1000;
const DELAY_TICKS = (NET.INTERP_DELAY_MS / 1000) * NET.SIM_HZ;

export interface InterpPlayer {
  id: number;
  flags: number;
  layer: number;
  x: number; y: number; z: number;
  yaw: number;
  pitch: number;
  hold: number;
  act: number;
  aux: number;
  tool: number;
  present: boolean;
}

export interface InterpCar {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  s: number;
  steer: number;
  hp: number;
  gLat: number;
  gLong: number;
  flags: number;
  comp: number[];
}

export interface InterpState {
  tick: number;
  phase: number;
  car: InterpCar;
  players: InterpPlayer[];
  count: number;
}

export function makeInterpState(): InterpState {
  const players: InterpPlayer[] = [];
  for (let i = 0; i < 8; i++) players.push({ id: 0, flags: 0, layer: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hold: 0, act: 0, aux: 0, tool: 0, present: false });
  return {
    tick: 0, phase: 0, count: 0, players,
    car: { px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, s: 0, steer: 0, hp: 100, gLat: 0, gLong: 0, flags: 0, comp: [0, 0, 0, 0] },
  };
}

function findPlayer(s: Snapshot, id: number): SnapPlayer | null {
  for (let i = 0; i < s.playerCount; i++) if (s.players[i].id === id) return s.players[i];
  return null;
}

export class SnapshotBuffer {
  private buf: Snapshot[] = [];
  private count = 0;
  private head = 0;
  /** serverTick ≈ nowMs × TICK_PER_MS + offset */
  private offset = NaN;
  latest: Snapshot | null = null;
  /** 封包晚到的平均毫秒數（相對於最快到達的封包），用來調整插值延遲 */
  jitterMs = 0;
  /** 目前使用的插值延遲（tick）：正常為 100 ms，網路不穩時自動加大（上限 400 ms） */
  delayTicks = DELAY_TICKS;
  private rt = NaN;
  private lastNow = 0;

  constructor() {
    for (let i = 0; i < CAP; i++) this.buf.push(makeSnapshot());
  }

  reset(): void {
    this.count = 0;
    this.head = 0;
    this.offset = NaN;
    this.latest = null;
    this.rt = NaN;
    this.jitterMs = 0;
    this.delayTicks = DELAY_TICKS;
  }

  push(s: Snapshot, arrivalMs: number): void {
    if (this.latest && s.tick <= this.latest.tick) return; // 亂序或重複
    const slot = this.buf[this.head];
    copySnapshot(slot, s);
    this.head = (this.head + 1) % CAP;
    this.count = Math.min(CAP, this.count + 1);
    this.latest = slot;
    const sample = s.tick - arrivalMs * TICK_PER_MS;
    if (Number.isNaN(this.offset)) this.offset = sample;
    else if (sample > this.offset) this.offset += (sample - this.offset) * 0.25;
    else this.offset += (sample - this.offset) * 0.02;
    // 晚到程度 → 插值延遲：平常 100 ms，晚到越多延遲越大，避免緩衝區用完造成卡頓
    const lateMs = Math.max(0, (this.offset - sample) / TICK_PER_MS);
    this.jitterMs += (lateMs - this.jitterMs) * 0.08;
    const delayMs = Math.min(400, Math.max(NET.INTERP_DELAY_MS, 40 + this.jitterMs * 2.5));
    this.delayTicks += (delayMs * TICK_PER_MS - this.delayTicks) * 0.1;
  }

  get size(): number {
    return this.count;
  }

  get lastRenderTick(): number {
    return this.rt;
  }

  get oldestTick(): number {
    return this.count ? this.at(0).tick : 0;
  }

  /** 估計的目前伺服器 tick（含小數） */
  serverTick(nowMs: number): number {
    return nowMs * TICK_PER_MS + this.offset;
  }

  /**
   * 渲染時鐘：每幀依真實經過時間前進，再以小增益修正到目標值。
   * 伺服器時鐘估計值更新時不會讓畫面跳格（120 fps 下的平滑度關鍵）。
   */
  renderTick(nowMs: number): number {
    const target = this.serverTick(nowMs) - this.delayTicks;
    if (Number.isNaN(this.rt) || Math.abs(target - this.rt) > 12) {
      this.rt = target;
    } else {
      const dtMs = Math.max(0, nowMs - this.lastNow);
      this.rt += dtMs * TICK_PER_MS;
      const err = target - this.rt;
      // 誤差在 1 秒左右收斂；速度修正上限 ±10%，避免可見的快慢變化
      const maxCorr = dtMs * TICK_PER_MS * 0.1;
      this.rt += Math.max(-maxCorr, Math.min(maxCorr, err * Math.min(1, dtMs / 1000)));
    }
    this.lastNow = nowMs;
    return this.rt;
  }

  private at(i: number): Snapshot {
    // i = 0 最舊
    return this.buf[(this.head - this.count + i + CAP * 2) % CAP];
  }

  /** 在 tick 時刻取樣；回傳 false 表示還沒有資料 */
  sample(tick: number, out: InterpState): boolean {
    if (this.count === 0) return false;
    let a = this.at(0), b = a;
    if (tick <= a.tick) {
      b = a;
    } else {
      let found = false;
      for (let i = 0; i < this.count - 1; i++) {
        const s0 = this.at(i), s1 = this.at(i + 1);
        if (tick >= s0.tick && tick <= s1.tick) { a = s0; b = s1; found = true; break; }
      }
      if (!found) { a = this.at(this.count - 1); b = a; }
    }
    let t = 0;
    if (b !== a && b.tick > a.tick) t = (tick - a.tick) / (b.tick - a.tick);
    // 超過最新快照時最多外插 3 tick（只用於車輛位置）
    let extra = 0;
    if (b === a && a === this.at(this.count - 1) && tick > a.tick) extra = Math.min(3, tick - a.tick) / NET.SIM_HZ;
    out.tick = tick;
    out.phase = b.phase;
    const ca = a.car, cb = b.car, c = out.car;
    c.px = ca.px + (cb.px - ca.px) * t + ca.vx * extra;
    c.py = ca.py + (cb.py - ca.py) * t + ca.vy * extra;
    c.pz = ca.pz + (cb.pz - ca.pz) * t + ca.vz * extra;
    // 四元數 nlerp（短弧）
    const d = ca.qx * cb.qx + ca.qy * cb.qy + ca.qz * cb.qz + ca.qw * cb.qw;
    const sg = d < 0 ? -1 : 1;
    let qx = ca.qx + (cb.qx * sg - ca.qx) * t, qy = ca.qy + (cb.qy * sg - ca.qy) * t, qz = ca.qz + (cb.qz * sg - ca.qz) * t, qw = ca.qw + (cb.qw * sg - ca.qw) * t;
    const ql = Math.hypot(qx, qy, qz, qw) || 1;
    c.qx = qx / ql; c.qy = qy / ql; c.qz = qz / ql; c.qw = qw / ql;
    c.vx = ca.vx + (cb.vx - ca.vx) * t; c.vy = ca.vy + (cb.vy - ca.vy) * t; c.vz = ca.vz + (cb.vz - ca.vz) * t;
    c.s = ca.s + (cb.s - ca.s) * t;
    c.steer = ca.steer + (cb.steer - ca.steer) * t;
    c.hp = cb.hp;
    c.gLat = ca.gLat + (cb.gLat - ca.gLat) * t;
    c.gLong = ca.gLong + (cb.gLong - ca.gLong) * t;
    c.flags = cb.flags;
    for (let i = 0; i < 4; i++) c.comp[i] = ca.comp[i] + (cb.comp[i] - ca.comp[i]) * t;
    // 玩家（車輛本地座標）
    out.count = b.playerCount;
    for (let i = 0; i < b.playerCount; i++) {
      const pb = b.players[i];
      const pa = findPlayer(a, pb.id) ?? pb;
      const o = out.players[i];
      o.id = pb.id;
      o.flags = pb.flags;
      o.layer = pb.layer;
      const jump = Math.abs(pa.x - pb.x) + Math.abs(pa.z - pb.z) > 1.2; // 上下駕駛座等瞬移不插值
      const tt = jump ? 1 : t;
      o.x = pa.x + (pb.x - pa.x) * tt;
      o.y = pa.y + (pb.y - pa.y) * tt;
      o.z = pa.z + (pb.z - pa.z) * tt;
      o.yaw = pa.yaw + angleDelta(pa.yaw, pb.yaw) * tt;
      o.pitch = pa.pitch + (pb.pitch - pa.pitch) * tt;
      o.hold = pa.hold + (pb.hold - pa.hold) * tt;
      o.act = pb.act; o.aux = pb.aux; o.tool = pb.tool;
      o.present = true;
    }
    return true;
  }
}
