/**
 * 零件、故障、工具與修補包（規格第 05、08 節，Phase 2）。
 * 伺服器權威：故障何時發生、修理是否成功都由伺服器判定；快照把狀態送給所有人。
 */
import { CAR, WHEEL, WHEELS } from './carLayout.ts';
import { VEHICLE, KMH, NITRO, FAULT } from './config.ts';
import type { VehicleMods } from './vehicle.ts';

// ───────────────────────────── 狀態編碼 ─────────────────────────────

/** 輪胎狀態（每個車輪一個，存在 wheels[i] 的低 3 位元） */
export const TIRE_OK = 0;
export const TIRE_LEAK = 1;
export const TIRE_FLAT = 2;
export const TIRE_LOOSE = 3;
/** wheels[i] 的第 4 位元：該輪懸吊斷裂 */
export const WHEEL_SUSP_BROKEN = 8;

/** engine 位元 */
export const ENGINE_FIRE = 1;
export const ENGINE_STALL = 2;

/** body 位元 */
export const BODY_HOOD = 1;
export const BODY_MUD = 2;
export const BODY_BATTERY = 4;

export const TOOL_IDS = ['jack', 'patch', 'wrench', 'extinguisher', 'wiper', 'gloves'] as const;
export type ToolId = typeof TOOL_IDS[number];
/** 工具在快照中的編號：0 = 沒有，1..6 = TOOL_IDS[i-1] */
export function toolCode(t: ToolId | null): number {
  return t ? TOOL_IDS.indexOf(t) + 1 : 0;
}
export function toolFromCode(c: number): ToolId | null {
  return c >= 1 && c <= TOOL_IDS.length ? TOOL_IDS[c - 1] : null;
}

/** 工具位置：holder 0 = 在工具箱，255 = 掉在車上（x,y,z），其他 = 拿著它的玩家 id */
export const HOLDER_RACK = 0;
export const HOLDER_DROPPED = 255;

export interface ToolState {
  holder: number;
  x: number;
  y: number;
  z: number;
}

export interface CarParts {
  /** 引擎熱度 0..1 */
  heat: number;
  /** 剩餘氮氣次數 */
  nitro: number;
  nitroActive: boolean;
  /** 每個車輪：輪胎狀態 | 懸吊斷裂位元 */
  wheels: number[];
  engine: number;
  body: number;
  /** 剩餘修補包 */
  kits: number;
  /** 請求讓位的玩家 id（0 = 沒有） */
  seatReq: number;
  tools: ToolState[];
}

export function makeCarParts(): CarParts {
  return {
    heat: 0, nitro: 0, nitroActive: false, wheels: [0, 0, 0, 0], engine: 0, body: 0, kits: 0, seatReq: 0,
    tools: TOOL_IDS.map(() => ({ holder: HOLDER_RACK, x: 0, y: 0, z: 0 })),
  };
}

export function copyCarParts(dst: CarParts, src: CarParts): CarParts {
  dst.heat = src.heat; dst.nitro = src.nitro; dst.nitroActive = src.nitroActive;
  for (let i = 0; i < 4; i++) dst.wheels[i] = src.wheels[i];
  dst.engine = src.engine; dst.body = src.body; dst.kits = src.kits; dst.seatReq = src.seatReq;
  for (let i = 0; i < dst.tools.length; i++) {
    const a = dst.tools[i], b = src.tools[i];
    a.holder = b.holder; a.x = b.x; a.y = b.y; a.z = b.z;
  }
  return dst;
}

// ───────────────────────────── 故障 ─────────────────────────────

export const FAULT_IDS = ['flat', 'leak', 'loose', 'fire', 'stall', 'hood', 'susp', 'mud', 'battery'] as const;
export type FaultId = typeof FAULT_IDS[number];

/** 【初始值】修理時間與需要的工具（規格第 08 節） */
export const FAULT_SPEC: Record<FaultId, { repairSec: number; tool: ToolId | null }> = {
  flat: { repairSec: 3, tool: 'jack' },
  leak: { repairSec: 1.5, tool: 'patch' },
  loose: { repairSec: 2, tool: 'wrench' },
  fire: { repairSec: 2.5, tool: 'extinguisher' },
  stall: { repairSec: 2, tool: 'wrench' },
  hood: { repairSec: 1.5, tool: null },
  susp: { repairSec: 3.5, tool: 'wrench' },
  mud: { repairSec: 2, tool: 'wiper' },
  battery: { repairSec: 2, tool: 'gloves' },
};

// ───────────────────────────── 互動目標 ─────────────────────────────

export type TargetKind = 'wheel' | 'susp' | 'engine' | 'hood' | 'windshield' | 'battery' | 'tool' | 'kit';

export interface Target {
  kind: TargetKind;
  /** 車輪／懸吊：車輪編號；工具：工具編號（0..5） */
  index: number;
  x: number;
  y: number;
  z: number;
  /** 瞄準半徑 */
  r: number;
}

/** 工具箱上的工具托盤（後車廂右側紅色工具箱頂部，2 排 × 3 格） */
export const TOOL_SLOTS = TOOL_IDS.map((_, i) => ({
  x: 0.44 + (i % 3) * 0.17,
  y: CAR.trunkFloorY + 0.38,
  z: 2.0 + Math.floor(i / 3) * 0.17,
}));

/** 修補包箱（後車廂尾端中央） */
export const KIT_BOX = { x: 0.0, y: CAR.trunkFloorY + 0.14, z: 2.17 } as const;

/** 固定的互動目標（掉落工具另外計算） */
export const TARGETS: readonly Target[] = [
  ...WHEELS.map((w, i) => ({ kind: 'wheel' as const, index: i, x: w.x * 1.05, y: WHEEL.radius, z: w.z, r: 0.36 })),
  ...WHEELS.map((w, i) => ({ kind: 'susp' as const, index: i, x: w.x * 0.84, y: WHEEL.mountY + 0.05, z: w.z + (w.front ? 0.28 : -0.28), r: 0.18 })),
  { kind: 'engine', index: 0, x: -0.05, y: 1.02, z: -1.8, r: 0.3 },
  { kind: 'hood', index: 0, x: 0, y: CAR.hoodY + 0.05, z: CAR.hoodFrontZ + 0.25, r: 0.32 },
  { kind: 'windshield', index: 0, x: 0, y: (CAR.hoodY + CAR.roofY) / 2, z: (CAR.windshieldBottomZ + CAR.windshieldTopZ) / 2, r: 0.45 },
  { kind: 'battery', index: 0, x: 0.72, y: 0.92, z: -1.93, r: 0.16 },
  ...TOOL_SLOTS.map((s, i) => ({ kind: 'tool' as const, index: i, x: s.x, y: s.y, z: s.z, r: 0.075 })),
  { kind: 'kit', index: 0, x: KIT_BOX.x, y: KIT_BOX.y, z: KIT_BOX.z, r: 0.14 },
];

/** 這個目標目前的故障（修理優先順序：最嚴重的先修）；沒有故障回傳 null */
export function targetFault(t: Target, parts: CarParts): FaultId | null {
  switch (t.kind) {
    case 'wheel': {
      const s = parts.wheels[t.index] & 7;
      return s === TIRE_FLAT ? 'flat' : s === TIRE_LOOSE ? 'loose' : s === TIRE_LEAK ? 'leak' : null;
    }
    case 'susp': return (parts.wheels[t.index] & WHEEL_SUSP_BROKEN) !== 0 ? 'susp' : null;
    case 'engine': return (parts.engine & ENGINE_FIRE) !== 0 ? 'fire' : (parts.engine & ENGINE_STALL) !== 0 ? 'stall' : null;
    case 'hood': return (parts.body & BODY_HOOD) !== 0 ? 'hood' : null;
    case 'windshield': return (parts.body & BODY_MUD) !== 0 ? 'mud' : null;
    case 'battery': return (parts.body & BODY_BATTERY) !== 0 ? 'battery' : null;
    default: return null;
  }
}

/**
 * 看向哪個目標：從眼睛沿視線方向，找距離 ≤ range、與視線的垂直距離 ≤ 半徑的目標，取最靠近視線的。
 * yaw/pitch 為車輛本地視角（前方 -Z）。dropped：掉在車上的工具（工具編號與位置）。
 * 伺服器以量化後的輸入計算，客戶端用同一個函式顯示提示，所以兩邊會選到同一個目標。
 */
export function pickTarget(
  eyeX: number, eyeY: number, eyeZ: number, yaw: number, pitch: number, range: number,
  dropped: readonly { index: number; x: number; y: number; z: number }[] = [],
): Target | null {
  const cp = Math.cos(pitch);
  const dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
  let best: Target | null = null;
  let bestScore = Infinity;
  const consider = (t: Target) => {
    const vx = t.x - eyeX, vy = t.y - eyeY, vz = t.z - eyeZ;
    const along = vx * dx + vy * dy + vz * dz;
    if (along <= 0.05) return;
    const dist = Math.hypot(vx, vy, vz);
    if (dist > range + t.r) return;
    const perp = Math.sqrt(Math.max(0, dist * dist - along * along));
    const slack = t.r + 0.04 + along * 0.03;
    if (perp > slack) return;
    const score = perp / slack + along * 0.05;
    if (score < bestScore) { bestScore = score; best = t; }
  };
  for (const t of TARGETS) consider(t);
  for (const d of dropped) consider({ kind: 'tool', index: d.index, x: d.x, y: d.y + 0.05, z: d.z, r: 0.14 });
  return best;
}

/** 修補包（規格：每局 2 個，長按 2 秒回復 20 HP） */
export const KITS = { COUNT: 2, HOLD_SEC: 2, HEAL: 20 } as const;

/** 依零件狀態計算車輛性能修正（伺服器與駕駛端預測共用） */
export function vehicleMods(parts: CarParts, out: VehicleMods): VehicleMods {
  let flat = false;
  let bias = 0;
  for (let i = 0; i < 4; i++) {
    const w = parts.wheels[i];
    const tire = w & 7;
    const left = WHEELS[i].x < 0;
    out.radiusDelta[i] = tire === TIRE_FLAT ? -0.13 : tire === TIRE_LEAK ? -0.03 : 0;
    out.gripMul[i] = tire === TIRE_FLAT ? 0.55 : tire === TIRE_LOOSE ? 0.85 : 1;
    out.rollMul[i] = tire === TIRE_FLAT ? 8 : 1;
    out.springMul[i] = (w & WHEEL_SUSP_BROKEN) !== 0 ? 0.35 : 1;
    if (tire === TIRE_FLAT) { flat = true; bias += left ? -FAULT.FLAT_PULL : FAULT.FLAT_PULL; }
    if ((w & WHEEL_SUSP_BROKEN) !== 0) bias += left ? -FAULT.SUSP_PULL : FAULT.SUSP_PULL;
  }
  const base = (parts.nitroActive ? VEHICLE.NITRO_TOP_SPEED_KMH : VEHICLE.TOP_SPEED_KMH) * KMH;
  out.topSpeed = flat ? base * FAULT.FLAT_TOP_MUL : base;
  out.accelBonus = parts.nitroActive ? NITRO.ACCEL_BONUS : 0;
  out.noPower = (parts.engine & ENGINE_STALL) !== 0;
  out.steerBias = Math.max(-0.2, Math.min(0.2, bias));
  return out;
}
