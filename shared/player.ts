/**
 * 玩家在車上的走動（車輛本地座標）。伺服器權威執行；客戶端以同一份程式碼做預測。
 */
import { PLAYER, INERTIA, GRIP } from './config.ts';
import {
  LAYER_COUNT, LAYER_INTERIOR, DRIVER_SEAT, CAR, standZone, zoneHeightAt, SPAWN_POINTS, GRIP_POINTS,
} from './carLayout.ts';
import { clamp, wrapAngle } from './math.ts';

export interface PlayerMotion {
  x: number;
  y: number;
  z: number;
  layer: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  seated: boolean;
}

export interface MoveIntent {
  moveX: number;
  moveY: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
}

export function makePlayerMotion(spawnIndex = 0): PlayerMotion {
  const sp = SPAWN_POINTS[spawnIndex % SPAWN_POINTS.length];
  const p: PlayerMotion = { x: sp.x, y: CAR.floorY, z: sp.z, layer: LAYER_INTERIOR, yaw: 0, pitch: 0, crouch: false, seated: false };
  snapToStandable(p);
  return p;
}

export function copyMotion(dst: PlayerMotion, src: PlayerMotion): PlayerMotion {
  dst.x = src.x; dst.y = src.y; dst.z = src.z; dst.layer = src.layer;
  dst.yaw = src.yaw; dst.pitch = src.pitch; dst.crouch = src.crouch; dst.seated = src.seated;
  return dst;
}

/** 量化到網路精度（mm），讓伺服器與客戶端預測從完全相同的狀態出發 */
export function quantizeMotion(p: PlayerMotion): void {
  p.x = Math.round(p.x * 1000) / 1000;
  p.y = Math.round(p.y * 1000) / 1000;
  p.z = Math.round(p.z * 1000) / 1000;
}

export function placeInSeat(p: PlayerMotion): void {
  p.seated = true;
  p.x = DRIVER_SEAT.x;
  p.z = DRIVER_SEAT.z;
  p.y = CAR.floorY;
  p.layer = LAYER_INTERIOR;
  p.crouch = false;
}

export function leaveSeat(p: PlayerMotion): void {
  p.seated = false;
  p.x = DRIVER_SEAT.exitX;
  p.z = DRIVER_SEAT.exitZ;
  p.y = CAR.floorY;
  p.layer = LAYER_INTERIOR;
  snapToStandable(p);
}

/** 尋找可站立的層，選擇高度最接近 currentY 的那一層（平手時保留目前層） */
function resolveStand(x: number, z: number, currentY: number, currentLayer: number, out: { layer: number; y: number; speedMul: number }): boolean {
  let bestDiff = Infinity;
  let found = false;
  for (let l = 0; l < LAYER_COUNT; l++) {
    const zone = standZone(l, x, z);
    if (!zone) continue;
    const h = zoneHeightAt(zone, z);
    const diff = Math.abs(h - currentY);
    if (diff > PLAYER.MAX_STEP) continue;
    if (diff < bestDiff - 1e-9 || (Math.abs(diff - bestDiff) <= 1e-9 && l === currentLayer)) {
      bestDiff = diff;
      out.layer = l;
      out.y = h;
      out.speedMul = zone.speedMul;
      found = true;
    }
  }
  return found;
}

const tmpStand = { layer: 0, y: 0, speedMul: 1 };

function tryStep(p: PlayerMotion, nx: number, nz: number): boolean {
  if (!resolveStand(nx, nz, p.y, p.layer, tmpStand)) return false;
  p.x = nx; p.z = nz; p.y = tmpStand.y; p.layer = tmpStand.layer;
  return true;
}

export function zoneSpeedMul(p: PlayerMotion): number {
  const zone = standZone(p.layer, p.x, p.z);
  return zone ? zone.speedMul : 1;
}

/** 移動並與車體碰撞（沿牆滑動）。子步長 4 cm，避免穿牆。 */
export function moveWithCollision(p: PlayerMotion, dx: number, dz: number): void {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / 0.04));
  const sx = dx / n, sz = dz / n;
  for (let i = 0; i < n; i++) {
    if (tryStep(p, p.x + sx, p.z + sz)) continue;
    if (sx !== 0 && tryStep(p, p.x + sx, p.z)) continue;
    if (sz !== 0 && tryStep(p, p.x, p.z + sz)) continue;
  }
}

export function stepPlayerMotion(p: PlayerMotion, input: MoveIntent, dt: number): void {
  p.yaw = wrapAngle(input.yaw);
  p.pitch = clamp(input.pitch, -PLAYER.PITCH_LIMIT, PLAYER.PITCH_LIMIT);
  if (p.seated) {
    placeInSeat(p);
    return;
  }
  p.crouch = input.crouch;
  let mx = clamp(input.moveX, -1, 1);
  let my = clamp(input.moveY, -1, 1);
  const m = Math.hypot(mx, my);
  if (m > 1) { mx /= m; my /= m; }
  if (m < 0.01) return;
  const speed = (p.crouch ? PLAYER.CROUCH_SPEED : PLAYER.WALK_SPEED) * zoneSpeedMul(p);
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw);
  // 前方 = (-sin, 0, -cos)，右方 = (cos, 0, -sin)
  const dx = (c * mx - s * my) * speed * dt;
  const dz = (-s * mx - c * my) * speed * dt;
  moveWithCollision(p, dx, dz);
}

/** 目前位置不可站立時（例如重連、離座），往外螺旋搜尋最近的可站點 */
export function snapToStandable(p: PlayerMotion): void {
  if (resolveStand(p.x, p.z, p.y, p.layer, tmpStand)) {
    p.y = tmpStand.y; p.layer = tmpStand.layer;
    return;
  }
  for (let r = 0.05; r < 3; r += 0.05) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const x = p.x + Math.cos(ang) * r, z = p.z + Math.sin(ang) * r;
      for (let l = 0; l < LAYER_COUNT; l++) {
        const zone = standZone(l, x, z);
        if (zone) {
          p.x = x; p.z = z; p.layer = l; p.y = zoneHeightAt(zone, z);
          return;
        }
      }
    }
  }
}

/** 伺服器端：同層玩家互相推開（軟碰撞）。依 id 順序處理，結果可重現。 */
export function separatePlayers(ps: PlayerMotion[]): void {
  const minD = PLAYER.RADIUS * 2;
  for (let i = 0; i < ps.length; i++) {
    for (let j = i + 1; j < ps.length; j++) {
      const a = ps[i], b = ps[j];
      if (a.seated || b.seated || a.layer !== b.layer || Math.abs(a.y - b.y) > 1) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d >= minD) continue;
      const nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
      const push = (minD - d) * 0.5;
      moveWithCollision(a, -nx * push, -nz * push);
      moveWithCollision(b, nx * push, nz * push);
    }
  }
}

/** 玩家是否在駕駛座互動範圍內（水平距離＋同在內層） */
export function inSeatRange(p: PlayerMotion, range: number): boolean {
  if (p.seated || p.layer !== LAYER_INTERIOR) return false;
  return Math.hypot(p.x - DRIVER_SEAT.x, p.z - DRIVER_SEAT.z) <= range;
}

// ───────────────────────────── 抓握與慣性（Phase 2）─────────────────────────────

/** 最近且抓得到的抓握點索引；沒有則回傳 -1。伺服器與客戶端預測共用 */
export function findGrip(p: PlayerMotion): number {
  if (p.seated) return -1;
  const handY = p.y + (p.crouch ? 0.65 : 1.0);
  let best = -1;
  let bestD: number = GRIP.RANGE;
  for (let i = 0; i < GRIP_POINTS.length; i++) {
    const g = GRIP_POINTS[i];
    if (Math.abs(g.y - handY) > GRIP.REACH_Y) continue;
    const d = Math.hypot(g.x - p.x, g.z - p.z);
    if (d <= bestD) { bestD = d; best = i; }
  }
  return best;
}

export interface InertiaResult {
  /** 這一步有滑動 */
  sliding: boolean;
  /** 被推到車身外緣（車外）：伺服器累計緩衝時間後判定甩飛 */
  atEdge: boolean;
  /** 從車頂、梯子等高處掉進車內較低的區域 */
  fell: boolean;
}

export function makeInertiaResult(): InertiaResult {
  return { sliding: false, atEdge: false, fell: false };
}

const FOOT_X = 0.97;

function insideFootprint(x: number, z: number): boolean {
  return Math.abs(x) <= FOOT_X && z >= CAR.hoodFrontZ - 0.05 && z <= CAR.trunkRearZ + 0.05;
}

/** 往指定位置掉到比目前低的可站立區域 */
function dropTo(p: PlayerMotion, x: number, z: number): boolean {
  let bestY = -Infinity;
  let bestL = -1;
  for (let l = 0; l < LAYER_COUNT; l++) {
    const zone = standZone(l, x, z);
    if (!zone) continue;
    const h = zoneHeightAt(zone, z);
    if (h < p.y - PLAYER.MAX_STEP && h > bestY) { bestY = h; bestL = l; }
  }
  if (bestL < 0) return false;
  p.x = x; p.z = z; p.y = bestY; p.layer = bestL;
  return true;
}

/**
 * 慣性滑動（每個模擬 tick 一次）。gLat > 0：車往右加速，玩家往左（-X）滑；gLong > 0：車往前加速，玩家往後（+Z）滑。
 * 【規格】側向 ≥ 0.75 G、縱向 ≥ 0.6 G 開始滑，速度與 G 成正比；蹲下門檻 ×1.3；抓握中只有 > 1.5 G 才滑。
 * 車廂與後車廂有車身擋著；車頂、梯子、擋風玻璃、引擎蓋（外部區域）滑到外緣會回報 atEdge。
 */
export function applyInertia(p: PlayerMotion, gLat: number, gLong: number, gripping: boolean, dt: number, out: InertiaResult): InertiaResult {
  out.sliding = false;
  out.atEdge = false;
  out.fell = false;
  if (p.seated) return out;
  const mul = p.crouch ? INERTIA.CROUCH_MUL : 1;
  const latTh = gripping ? INERTIA.GRIP_G : INERTIA.LAT_G * mul;
  const longTh = gripping ? INERTIA.GRIP_G : INERTIA.LONG_G * mul;
  const vx = Math.abs(gLat) >= latTh ? -gLat * INERTIA.SPEED_PER_G : 0;
  const vz = Math.abs(gLong) >= longTh ? gLong * INERTIA.SPEED_PER_G : 0;
  if (vx === 0 && vz === 0) return out;
  out.sliding = true;
  const dx = vx * dt, dz = vz * dt;
  const x0 = p.x, z0 = p.z;
  moveWithCollision(p, dx, dz);
  const blockedX = dx !== 0 && Math.abs(p.x - x0) < Math.abs(dx) * 0.3;
  const blockedZ = dz !== 0 && Math.abs(p.z - z0) < Math.abs(dz) * 0.3;
  if (!blockedX && !blockedZ) return out;
  const zone = standZone(p.layer, p.x, p.z);
  if (!zone || !zone.exterior) return out;
  const bx = blockedX ? Math.sign(dx) : 0;
  const bz = blockedZ ? Math.sign(dz) : 0;
  // 外緣外側如果還在車上（例如梯子旁、車頂後緣下方就是後車廂）：掉進去，不算甩飛
  for (const reach of [0.45, 0.65, 0.85]) {
    const lx = p.x + bx * reach, lz = p.z + bz * reach;
    if (!insideFootprint(lx, lz)) break;
    if (dropTo(p, lx, lz)) { out.fell = true; return out; }
  }
  if (insideFootprint(p.x + bx * 0.45, p.z + bz * 0.45)) return out;
  out.atEdge = true;
  return out;
}

/** 放回車上指定位置（被救回、爬回、重生）：優先找車內層、離指定點最近的可站位置 */
export function placeOnCar(p: PlayerMotion, x: number, z: number): void {
  p.seated = false;
  p.crouch = false;
  for (let r = 0; r < 1.5; r += 0.05) {
    const n = r === 0 ? 1 : 16;
    for (let a = 0; a < n; a++) {
      const ang = (a / n) * Math.PI * 2;
      const px = x + Math.cos(ang) * r, pz = z + Math.sin(ang) * r;
      const zone = standZone(LAYER_INTERIOR, px, pz);
      if (!zone) continue;
      const y = zoneHeightAt(zone, pz);
      if (resolveStand(px, pz, y, LAYER_INTERIOR, tmpStand) && tmpStand.layer === LAYER_INTERIOR) {
        p.x = px; p.z = pz; p.y = tmpStand.y; p.layer = LAYER_INTERIOR;
        return;
      }
    }
  }
  p.layer = LAYER_INTERIOR; p.x = x; p.z = z; p.y = CAR.floorY;
  snapToStandable(p);
}
