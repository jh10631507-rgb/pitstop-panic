/**
 * 簡化 raycast 車輛模型（伺服器權威；客戶端可用同一份程式碼預測）。
 *
 * - 剛體：質量、慣性張量（箱型近似）、重力
 * - 每輪獨立 raycast 懸吊（彈簧＋阻尼＋防觸底）
 * - 輪胎：以衝量消除側滑速度，受摩擦圓（μN）限制 → 側向力超過極限時打滑
 * - 四輪驅動，引擎曲線（高速加速變慢），四輪煞車
 * - 轉向角隨速度縮小
 * - 護欄碰撞（衝量＋位置修正＋依撞擊速度扣血）、車底與路面接觸
 */
import { VEHICLE, KMH } from './config.ts';
import { CAR, WHEEL, WHEELS, BODY_CORNERS, BODY_BOTTOM } from './carLayout.ts';
import type { Road } from './road.ts';
import { roadProject, roadSample, makeProjection, makeRoadPoint } from './road.ts';
import type { Vec3, Quat } from './math.ts';
import { v3, quat, clamp, lerp, qrotate, qrotateInv, qnormalize, qfromYaw } from './math.ts';

export type DriveMode = 'parked' | 'launch' | 'coast' | 'driver';

export interface VehicleControl {
  mode: DriveMode;
  throttle: number;
  brake: number;
  steer: number;
  /** 損傷與氮氣對性能的影響（Phase 2）；省略時視為完好 */
  mods?: VehicleMods;
}

/** 【規格】損傷影響性能：爆胎降極速並偏向一側、懸吊斷裂增加晃動、熄火沒有動力；氮氣提高極速與加速 */
export interface VehicleMods {
  /** 極速 (m/s) */
  topSpeed: number;
  /** 額外加速度 (m/s²)（氮氣） */
  accelBonus: number;
  /** 引擎沒有動力（熄火） */
  noPower: boolean;
  /** 每輪：有效半徑變化 (m)（爆胎時變小，車身往該角落下沉） */
  radiusDelta: number[];
  /** 每輪：彈簧倍率（懸吊斷裂） */
  springMul: number[];
  /** 每輪：抓地倍率（爆胎、鬆動） */
  gripMul: number[];
  /** 每輪：滾動阻力倍率（爆胎時輪框磨地） */
  rollMul: number[];
  /** 方向盤偏移（爆胎往故障側拉） */
  steerBias: number;
}

export function makeVehicleMods(): VehicleMods {
  return {
    topSpeed: VEHICLE.TOP_SPEED_KMH * KMH, accelBonus: 0, noPower: false,
    radiusDelta: [0, 0, 0, 0], springMul: [1, 1, 1, 1], gripMul: [1, 1, 1, 1], rollMul: [1, 1, 1, 1], steerBias: 0,
  };
}

const NO_MODS = makeVehicleMods();

export interface VehicleState {
  /** 原點（車底中心、地面高度）的世界座標 */
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  /** 質心速度與角速度（世界座標） */
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  /** 道路弧長與橫向偏移 */
  s: number;
  lateral: number;
  /** 實際方向盤位置 [-1, 1] */
  steer: number;
  comp: number[];
  spin: number[];
  contact: number;
  /** 前進速度 (m/s)，倒車為負 */
  speed: number;
  gLat: number;
  gLong: number;
  hp: number;
  impactCooldown: number;
  /** -1 = 左護欄、1 = 右護欄、0 = 無 */
  railContact: number;
}

export interface ImpactEvent {
  side: number;
  speed: number;
  damage: number;
  s: number;
}

export interface VehicleEvents {
  impacts: ImpactEvent[];
}

const G = 9.81;
const M = VEHICLE.MASS;
const INV_M = 1 / M;
const IB = CAR.inertiaBox;
const IX = (M / 12) * (IB.h * IB.h + IB.l * IB.l);
const IY = (M / 12) * (IB.w * IB.w + IB.l * IB.l);
const IZ = (M / 12) * (IB.w * IB.w + IB.h * IB.h);
const INV_IX = 1 / IX, INV_IY = 1 / IY, INV_IZ = 1 / IZ;
const COM_LOCAL = v3(0, CAR.comY, 0);
const REST_COMP = (M * G) / 4 / VEHICLE.SPRING_K;
/** 懸吊最大伸長長度：靜止時輪心剛好在 WHEEL.radius 高度 */
export const SUSP_MAX = WHEEL.mountY - WHEEL.radius + REST_COMP;
const BUMP_START = 0.3;
const TOP_SPEED = VEHICLE.TOP_SPEED_KMH * KMH;
const REVERSE_TOP = VEHICLE.REVERSE_TOP_SPEED_KMH * KMH;
const ENGINE_TOP = TOP_SPEED * 1.1;
const ROLL_RESIST = 0.015;
const DRAG = 0.45;
const LAT_GRIP = 0.85;
const WHEELBASE = WHEEL.zRear - WHEEL.zFront;

export function restCompression(): number {
  return REST_COMP;
}

export function maxSteerAngle(speed: number): number {
  const v = Math.abs(speed);
  return Math.min(0.6, (WHEELBASE * 12.5) / Math.max(v * v, 1));
}

/** 引擎曲線：低速提供 ACCEL，越接近極速越弱 */
export function driveAccel(speed: number, top: number): number {
  if (speed >= top) return 0;
  const x = Math.max(0, speed) / ENGINE_TOP;
  return VEHICLE.ACCEL * 1.08 * Math.max(0, 1 - x * x * 0.82);
}

export function createVehicle(road: Road, s: number): VehicleState {
  const pt = roadSample(road, s, makeRoadPoint());
  const q = qfromYaw(quat(), pt.heading);
  return {
    px: pt.x, py: pt.y, pz: pt.z,
    qx: q.x, qy: q.y, qz: q.z, qw: q.w,
    vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
    s, lateral: 0, steer: 0,
    comp: [REST_COMP, REST_COMP, REST_COMP, REST_COMP],
    spin: [0, 0, 0, 0],
    contact: 15,
    speed: 0, gLat: 0, gLong: 0,
    hp: VEHICLE.MAX_HP,
    impactCooldown: 0,
    railContact: 0,
  };
}

export function copyVehicle(dst: VehicleState, src: VehicleState): VehicleState {
  dst.px = src.px; dst.py = src.py; dst.pz = src.pz;
  dst.qx = src.qx; dst.qy = src.qy; dst.qz = src.qz; dst.qw = src.qw;
  dst.vx = src.vx; dst.vy = src.vy; dst.vz = src.vz;
  dst.wx = src.wx; dst.wy = src.wy; dst.wz = src.wz;
  dst.s = src.s; dst.lateral = src.lateral; dst.steer = src.steer;
  for (let i = 0; i < 4; i++) { dst.comp[i] = src.comp[i]; dst.spin[i] = src.spin[i]; }
  dst.contact = src.contact; dst.speed = src.speed; dst.gLat = src.gLat; dst.gLong = src.gLong;
  dst.hp = src.hp; dst.impactCooldown = src.impactCooldown; dst.railContact = src.railContact;
  return dst;
}

// ── 暫存（避免配置） ──
const q = quat();
const com = v3();
const tmp = v3();
const tmp2 = v3();
const up = v3();
const fwd = v3();
const right = v3();
const mountW = v3();
const r = v3();
const vc = v3();
const nR = v3();
const fT = v3();
const wf = v3();
const imp = v3();
const proj = makeProjection();
const rpt = makeRoadPoint();
const W = [0, 1, 2, 3].map(() => ({ r: v3(), f: v3(), s: v3() }));
const wN = [0, 0, 0, 0];
const wLong = [0, 0, 0, 0];
const wVLong = [0, 0, 0, 0];

function loadQ(st: VehicleState): void {
  q.x = st.qx; q.y = st.qy; q.z = st.qz; q.w = st.qw;
}

/** out = I_world⁻¹ · vec */
function invInertia(out: Vec3, qq: Quat, vec: Vec3): Vec3 {
  qrotateInv(out, qq, vec);
  out.x *= INV_IX; out.y *= INV_IY; out.z *= INV_IZ;
  return qrotate(out, qq, out);
}

function cross(o: Vec3, a: Vec3, b: Vec3): Vec3 {
  const x = a.y * b.z - a.z * b.y;
  const y = a.z * b.x - a.x * b.z;
  const z = a.x * b.y - a.y * b.x;
  o.x = x; o.y = y; o.z = z; return o;
}

/** 在相對質心 rr 的位置施加衝量 J */
function applyImpulse(st: VehicleState, J: Vec3, rr: Vec3): void {
  st.vx += J.x * INV_M; st.vy += J.y * INV_M; st.vz += J.z * INV_M;
  cross(tmp2, rr, J);
  invInertia(tmp2, q, tmp2);
  st.wx += tmp2.x; st.wy += tmp2.y; st.wz += tmp2.z;
}

/** 在 rr 處沿方向 n 的有效質量 */
function effMass(rr: Vec3, n: Vec3): number {
  cross(tmp2, rr, n);
  invInertia(tmp2, q, tmp2);
  cross(tmp2, tmp2, rr);
  const k = INV_M + (tmp2.x * n.x + tmp2.y * n.y + tmp2.z * n.z);
  return 1 / k;
}

/** 接觸點速度 = v + w × r */
function pointVel(out: Vec3, st: VehicleState, rr: Vec3): Vec3 {
  out.x = st.vx + (st.wy * rr.z - st.wz * rr.y);
  out.y = st.vy + (st.wz * rr.x - st.wx * rr.z);
  out.z = st.vz + (st.wx * rr.y - st.wy * rr.x);
  return out;
}

function roadNormal(out: Vec3, heading: number, grade: number): Vec3 {
  // N = normalize(R × T)，R = (cos h, 0, -sin h)，T = (-sin h, g, -cos h)
  const ch = Math.cos(heading), sh = Math.sin(heading);
  const x = 0 * -ch - (-sh) * grade;
  const y = (-sh) * (-sh) - ch * -ch;
  const z = ch * grade - 0 * -sh;
  const l = Math.hypot(x, y, z) || 1;
  out.x = x / l; out.y = y / l; out.z = z / l;
  return out;
}

function substep(st: VehicleState, ctl: VehicleControl, road: Road, h: number, subIndex: number): void {
  loadQ(st);
  qrotate(tmp, q, COM_LOCAL);
  com.x = st.px + tmp.x; com.y = st.py + tmp.y; com.z = st.pz + tmp.z;
  qrotate(up, q, v3set1(tmp, 0, 1, 0));
  qrotate(fwd, q, v3set1(tmp, 0, 0, -1));
  qrotate(right, q, v3set1(tmp, 1, 0, 0));

  st.vy -= G * h;

  const vLongBody = st.vx * fwd.x + st.vy * fwd.y + st.vz * fwd.z;
  const steerAngle = st.steer * maxSteerAngle(vLongBody);
  const cs = Math.cos(steerAngle), sn = Math.sin(steerAngle);
  const mods = ctl.mods ?? NO_MODS;
  const top = mods.topSpeed;

  // 驅動力
  let driveF = 0;
  let brake = clamp(ctl.brake, 0, 1);
  if (ctl.mode === 'driver') {
    const thr = clamp(ctl.throttle, 0, 1);
    if (thr > 0 && !mods.noPower) {
      driveF = M * driveAccel(vLongBody, top) * thr;
      if (mods.accelBonus > 0 && vLongBody < top) driveF += M * mods.accelBonus * thr;
    }
    // 停住後按煞車＝倒車
    if (brake > 0 && thr === 0 && vLongBody < 0.6) {
      brake = 0;
      if (vLongBody > -REVERSE_TOP && !mods.noPower) driveF = -M * 2.2 * clamp(ctl.brake, 0, 1);
    }
  } else if (ctl.mode === 'launch') {
    const target = 40 * KMH;
    const thr = clamp((target - vLongBody) * 0.6, 0, 1);
    if (!mods.noPower) driveF = M * driveAccel(vLongBody, top) * thr;
  } else if (ctl.mode === 'parked') {
    brake = 1;
  }

  // 第一輪：懸吊（只依位置計算，與順序無關）並記錄接觸幾何
  let contact = 0;
  for (let i = 0; i < 4; i++) {
    const wd = WHEELS[i];
    tmp.x = wd.x; tmp.y = WHEEL.mountY; tmp.z = wd.z;
    qrotate(mountW, q, tmp);
    mountW.x += st.px; mountW.y += st.py; mountW.z += st.pz;
    roadProject(road, mountW.x, mountW.z, st.s, proj);
    roadNormal(nR, proj.heading, proj.grade);
    // 射線 mountW + t·(-up) 與路面平面（過 (x, height, z)、法線 nR）的交點
    const denom = -(up.x * nR.x + up.y * nR.y + up.z * nR.z);
    if (denom > -0.3) { st.comp[i] = 0; continue; }
    const t = ((proj.height - mountW.y) * nR.y) / denom;
    const len = t - (WHEEL.radius + mods.radiusDelta[i]);
    let c = SUSP_MAX - len;
    if (c <= 0) { st.comp[i] = 0; continue; }
    if (c > SUSP_MAX) c = SUSP_MAX;
    contact |= 1 << i;
    const compVel = (c - st.comp[i]) / h;
    st.comp[i] = c;
    const sm = mods.springMul[i];
    let N = VEHICLE.SPRING_K * sm * c + VEHICLE.SPRING_DAMP * (0.4 + 0.6 * sm) * compVel;
    if (c > BUMP_START) N += VEHICLE.SPRING_K * 8 * (c - BUMP_START);
    if (N < 0) N = 0;
    if (N > 40000) N = 40000;
    wN[i] = N;

    const w = W[i];
    w.r.x = mountW.x - up.x * t - com.x;
    w.r.y = mountW.y - up.y * t - com.y;
    w.r.z = mountW.z - up.z * t - com.z;
    imp.x = up.x * N * h; imp.y = up.y * N * h; imp.z = up.z * N * h;
    applyImpulse(st, imp, w.r);

    // 輪胎座標：前輪依轉向角旋轉（steer > 0 = 右轉：fwd·cos + right·sin）
    if (wd.front) {
      wf.x = fwd.x * cs + right.x * sn;
      wf.y = fwd.y * cs + right.y * sn;
      wf.z = fwd.z * cs + right.z * sn;
    } else {
      wf.x = fwd.x; wf.y = fwd.y; wf.z = fwd.z;
    }
    const dn = wf.x * nR.x + wf.y * nR.y + wf.z * nR.z;
    fT.x = wf.x - nR.x * dn; fT.y = wf.y - nR.y * dn; fT.z = wf.z - nR.z * dn;
    const fl = Math.hypot(fT.x, fT.y, fT.z) || 1;
    w.f.x = fT.x / fl; w.f.y = fT.y / fl; w.f.z = fT.z / fl;
    cross(w.s, w.f, nR);
  }

  // 第二輪：縱向（驅動、煞車、滾動阻力）— 全部從同一個速度狀態計算後一起套用，左右對稱不產生偏航
  for (let i = 0; i < 4; i++) {
    if (!(contact & (1 << i))) { wLong[i] = 0; continue; }
    const w = W[i];
    pointVel(vc, st, w.r);
    const vLong = vc.x * w.f.x + vc.y * w.f.y + vc.z * w.f.z;
    wVLong[i] = vLong;
    const kLong = effMass(w.r, w.f);
    let jLong = 0;
    // 四輪驅動（見 BALANCE.md：前驅在起步時受重量轉移限制，達不到 4.5 m/s²）
    if (driveF !== 0) jLong += driveF * 0.25 * h;
    if (brake > 0 && Math.abs(vLong) > 1e-4) {
      const want = Math.abs(vLong) * kLong;
      // 每輪上限略高於 1/4：煞車時重量前移，後輪受摩擦圓限制
      const cap = (M * VEHICLE.BRAKE_DECEL * 0.28) * brake * h;
      jLong -= Math.sign(vLong) * Math.min(want, cap);
    }
    if (Math.abs(vLong) > 1e-4) {
      jLong -= Math.sign(vLong) * Math.min(Math.abs(vLong) * kLong * 0.5, ROLL_RESIST * mods.rollMul[i] * wN[i] * h);
    }
    const maxJ = VEHICLE.TIRE_MU * mods.gripMul[i] * wN[i] * h;
    if (jLong > maxJ) jLong = maxJ;
    if (jLong < -maxJ) jLong = -maxJ;
    wLong[i] = jLong;
  }
  for (let i = 0; i < 4; i++) {
    if (!(contact & (1 << i)) || wLong[i] === 0) continue;
    const w = W[i];
    imp.x = w.f.x * wLong[i]; imp.y = w.f.y * wLong[i]; imp.z = w.f.z * wLong[i];
    applyImpulse(st, imp, w.r);
  }

  // 第三輪：側向抓地（依序套用，每個子步交替順序以消除偏差），受摩擦圓剩餘額度限制
  for (let k = 0; k < 4; k++) {
    const i = (subIndex & 1) === 0 ? k : 3 - k;
    if (!(contact & (1 << i))) continue;
    const w = W[i];
    pointVel(vc, st, w.r);
    const vLat = vc.x * w.s.x + vc.y * w.s.y + vc.z * w.s.z;
    const kLat = effMass(w.r, w.s);
    let jLat = -vLat * kLat * LAT_GRIP;
    const maxJ = VEHICLE.TIRE_MU * mods.gripMul[i] * wN[i] * h;
    const budget = Math.sqrt(Math.max(0, maxJ * maxJ - wLong[i] * wLong[i]));
    if (jLat > budget) jLat = budget;
    if (jLat < -budget) jLat = -budget;
    imp.x = w.s.x * jLat; imp.y = w.s.y * jLat; imp.z = w.s.z * jLat;
    applyImpulse(st, imp, w.r);
  }
  for (let i = 0; i < 4; i++) {
    if (contact & (1 << i)) st.spin[i] = (st.spin[i] + (wVLong[i] / WHEEL.radius) * h) % (Math.PI * 2);
  }
  // 懸空車輪維持目前轉速顯示
  st.contact = contact;

  // 空氣阻力
  const sp = Math.hypot(st.vx, st.vy, st.vz);
  if (sp > 0) {
    const k = Math.min(1, (DRAG * sp * h) / M);
    st.vx -= st.vx * k; st.vy -= st.vy * k; st.vz -= st.vz * k;
  }
  // 無人駕駛減速
  if (ctl.mode === 'coast' && contact !== 0) {
    const vL = st.vx * fwd.x + st.vy * fwd.y + st.vz * fwd.z;
    const dv = Math.min(Math.abs(vL), VEHICLE.AUTOPILOT_DECEL * h);
    const sgn = Math.sign(vL);
    st.vx -= fwd.x * dv * sgn; st.vy -= fwd.y * dv * sgn; st.vz -= fwd.z * dv * sgn;
  }

  // 角速度阻尼
  const ad = 1 - 0.4 * h;
  st.wx *= ad; st.wy *= ad; st.wz *= ad;

  // 積分：質心與姿態
  com.x += st.vx * h; com.y += st.vy * h; com.z += st.vz * h;
  const hw = 0.5 * h;
  const nqx = q.x + hw * (st.wx * q.w + st.wy * q.z - st.wz * q.y);
  const nqy = q.y + hw * (st.wy * q.w + st.wz * q.x - st.wx * q.z);
  const nqz = q.z + hw * (st.wz * q.w + st.wx * q.y - st.wy * q.x);
  const nqw = q.w + hw * (-st.wx * q.x - st.wy * q.y - st.wz * q.z);
  q.x = nqx; q.y = nqy; q.z = nqz; q.w = nqw;
  qnormalize(q, q);
  st.qx = q.x; st.qy = q.y; st.qz = q.z; st.qw = q.w;
  qrotate(tmp, q, COM_LOCAL);
  st.px = com.x - tmp.x; st.py = com.y - tmp.y; st.pz = com.z - tmp.z;
}

function v3set1(o: Vec3, x: number, y: number, z: number): Vec3 {
  o.x = x; o.y = y; o.z = z; return o;
}

/** 護欄碰撞：每側取穿透最深的檢查點 */
function railCollide(st: VehicleState, road: Road, events: VehicleEvents | null): void {
  loadQ(st);
  qrotate(tmp, q, COM_LOCAL);
  com.x = st.px + tmp.x; com.y = st.py + tmp.y; com.z = st.pz + tmp.z;
  st.railContact = 0;
  const limit = road.halfWidth - 0.05;
  for (const side of [-1, 1]) {
    let bestPen = 0;
    let bx = 0, by = 0, bz = 0, bs = st.s;
    for (const c of BODY_CORNERS) {
      if (Math.sign(c.x) !== side) continue;
      tmp.x = c.x; tmp.y = c.y; tmp.z = c.z;
      qrotate(tmp, q, tmp);
      const wx = st.px + tmp.x, wy = st.py + tmp.y, wz = st.pz + tmp.z;
      roadProject(road, wx, wz, st.s, proj);
      const pen = proj.lateral * side - limit;
      if (pen > bestPen) { bestPen = pen; bx = wx; by = wy; bz = wz; bs = proj.s; }
    }
    if (bestPen <= 0) continue;
    st.railContact = side;
    roadSample(road, bs, rpt);
    // 指向道路中心的法線
    const nx = -side * rpt.rx, nz = -side * rpt.rz;
    st.px += nx * bestPen; st.pz += nz * bestPen;
    com.x += nx * bestPen; com.z += nz * bestPen;
    r.x = bx + nx * bestPen - com.x; r.y = by - com.y; r.z = bz + nz * bestPen - com.z;
    pointVel(vc, st, r);
    const vn = vc.x * nx + vc.z * nz;
    if (vn >= 0) continue;
    tmp.x = nx; tmp.y = 0; tmp.z = nz;
    const k = effMass(r, tmp);
    const j = -(1 + VEHICLE.RAIL_RESTITUTION) * vn * k;
    imp.x = nx * j; imp.y = 0; imp.z = nz * j;
    applyImpulse(st, imp, r);
    // 沿護欄的摩擦
    pointVel(vc, st, r);
    const tx = rpt.fx, tz = rpt.fz;
    const vt = vc.x * tx + vc.z * tz;
    tmp.x = tx; tmp.y = 0; tmp.z = tz;
    const kt = effMass(r, tmp);
    const jt = clamp(-vt * kt, -VEHICLE.RAIL_FRICTION * j, VEHICLE.RAIL_FRICTION * j);
    imp.x = tx * jt; imp.y = 0; imp.z = tz * jt;
    applyImpulse(st, imp, r);

    const impactSpeed = -vn;
    if (impactSpeed > VEHICLE.IMPACT_SPEED_MIN && st.impactCooldown <= 0) {
      const t = clamp((impactSpeed - VEHICLE.IMPACT_SPEED_MIN) / (VEHICLE.IMPACT_SPEED_MAX - VEHICLE.IMPACT_SPEED_MIN), 0, 1);
      const damage = Math.round(lerp(VEHICLE.IMPACT_DAMAGE_MIN, VEHICLE.IMPACT_DAMAGE_MAX, t));
      st.hp = Math.max(0, st.hp - damage);
      st.impactCooldown = VEHICLE.IMPACT_COOLDOWN_SEC;
      if (events) events.impacts.push({ side, speed: impactSpeed, damage, s: st.s });
    }
  }
}

/** 車底接觸路面（懸吊觸底、翻車時防止穿過路面） */
function groundCollide(st: VehicleState, road: Road): void {
  loadQ(st);
  qrotate(tmp, q, COM_LOCAL);
  com.x = st.px + tmp.x; com.y = st.py + tmp.y; com.z = st.pz + tmp.z;
  for (const c of BODY_BOTTOM) {
    tmp.x = c.x; tmp.y = c.y; tmp.z = c.z;
    qrotate(tmp, q, tmp);
    const wx = st.px + tmp.x, wy = st.py + tmp.y, wz = st.pz + tmp.z;
    roadProject(road, wx, wz, st.s, proj);
    const pen = proj.height - wy;
    if (pen <= 0) continue;
    st.py += pen; com.y += pen;
    r.x = wx - com.x; r.y = wy + pen - com.y; r.z = wz - com.z;
    pointVel(vc, st, r);
    if (vc.y >= 0) continue;
    tmp.x = 0; tmp.y = 1; tmp.z = 0;
    const k = effMass(r, tmp);
    const j = -1.1 * vc.y * k;
    imp.x = 0; imp.y = j; imp.z = 0;
    applyImpulse(st, imp, r);
    // 摩擦
    pointVel(vc, st, r);
    const hv = Math.hypot(vc.x, vc.z);
    if (hv > 1e-4) {
      tmp.x = vc.x / hv; tmp.y = 0; tmp.z = vc.z / hv;
      const kt = effMass(r, tmp);
      const jt = Math.min(hv * kt, 0.6 * j);
      imp.x = -tmp.x * jt; imp.y = 0; imp.z = -tmp.z * jt;
      applyImpulse(st, imp, r);
    }
  }
}

/** 安全網：數值異常或掉出道路範圍時把車放回路面 */
function sanityGuard(st: VehicleState, road: Road): void {
  const bad = !Number.isFinite(st.px + st.py + st.pz + st.vx + st.vy + st.vz + st.wx + st.wy + st.wz + st.qw);
  roadProject(road, st.px, st.pz, st.s, proj);
  if (bad || Math.abs(proj.lateral) > road.halfWidth + 3 || st.py < proj.height - 4) {
    const s = bad ? st.s : proj.s;
    const fresh = createVehicle(road, clamp(s, road.sMin + 10, road.sMax - 10));
    const hp = st.hp;
    copyVehicle(st, fresh);
    st.hp = hp;
  }
  // 道路兩端的擋牆
  if (proj.s < road.sMin + 3 || proj.s > road.sMax - 3) {
    roadSample(road, proj.s, rpt);
    const vL = st.vx * rpt.fx + st.vz * rpt.fz;
    const outward = proj.s < road.sMin + 3 ? -1 : 1;
    if (vL * outward > 0) { st.vx -= rpt.fx * vL; st.vz -= rpt.fz * vL; }
  }
}

const v0 = v3();
const acc = v3();

export function stepVehicle(st: VehicleState, ctl: VehicleControl, road: Road, dt: number, events: VehicleEvents | null = null): void {
  // 方向盤平滑（回正比打方向快）；爆胎時往故障側拉
  const bias = ctl.mods ? ctl.mods.steerBias : 0;
  const target = clamp((ctl.mode === 'driver' ? clamp(ctl.steer, -1, 1) : 0) + (ctl.mode === 'parked' ? 0 : bias), -1, 1);
  const returning = Math.abs(target) < Math.abs(st.steer) || target * st.steer < 0;
  const rate = returning ? 6 : 3.5;
  st.steer += clamp(target - st.steer, -rate * dt, rate * dt);

  v0.x = st.vx; v0.y = st.vy; v0.z = st.vz;
  const n = VEHICLE.SUBSTEPS;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    substep(st, ctl, road, h, i);
    railCollide(st, road, events);
    groundCollide(st, road);
  }
  sanityGuard(st, road);

  st.impactCooldown = Math.max(0, st.impactCooldown - dt);
  loadQ(st);
  qrotate(fwd, q, v3set1(tmp, 0, 0, -1));
  st.speed = st.vx * fwd.x + st.vy * fwd.y + st.vz * fwd.z;

  // 車體加速度（G 值，供玩家滑動與畫面效果使用）
  acc.x = (st.vx - v0.x) / dt; acc.y = (st.vy - v0.y) / dt; acc.z = (st.vz - v0.z) / dt;
  qrotateInv(acc, q, acc);
  const a = 1 - Math.exp(-dt / 0.12);
  st.gLat += (acc.x / G - st.gLat) * a;
  st.gLong += (-acc.z / G - st.gLong) * a;

  roadProject(road, st.px, st.pz, st.s, proj);
  st.s = proj.s;
  st.lateral = proj.lateral;
}

/** 車輪在車輛本地座標的輪心 Y（供繪製） */
export function wheelCenterY(comp: number): number {
  return WHEEL.mountY - (SUSP_MAX - comp) ;
}

export function speedKmh(st: VehicleState): number {
  return st.speed * 3.6;
}
