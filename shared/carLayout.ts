/**
 * Kuroda Bitz 的車體尺寸、可行走區域、座位與零件清單。
 * 物理、玩家走動與 3D 模型共用這一份常數（見 DECISIONS D-009）。
 *
 * 車輛本地座標：原點在車底中心的地面高度（靜止時輪胎接地點的高度），-Z = 車頭，+X = 右，+Y = 上。
 */
import { PLAYER } from './config.ts';

export const CAR = {
  length: 4.8,
  halfWidth: 1.0,
  frontZ: -2.4,
  rearZ: 2.35,
  bodyBottomY: 0.25,
  floorY: 0.40,
  trunkFloorY: 0.95,
  hoodY: 1.2,
  roofY: 2.4,
  roofInnerY: 2.3,
  /** 擋風玻璃下緣（引擎蓋後緣）與上緣（車頂前緣） */
  windshieldBottomZ: -1.3,
  windshieldTopZ: -0.35,
  /** 車頂後緣（後車廂開口上方） */
  roofRearZ: 1.45,
  hoodFrontZ: -2.3,
  trunkRearZ: 2.3,
  /** 車廂地板到後車廂貨台的斜階 */
  cabinStepZ0: 1.05,
  cabinStepZ1: 1.55,
  /** 梯子：靠左側內壁，從貨台後端爬到車頂左後角 */
  ladderX0: -0.9,
  ladderX1: -0.3,
  ladderBottomZ: 2.0,
  /** 質心（相對原點）【初始值】 */
  comY: 0.62,
  /** 物理用車體轉動慣量的等效尺寸 */
  inertiaBox: { w: 2.0, h: 1.6, l: 4.8 },
} as const;

export const WHEEL = {
  radius: 0.42,
  width: 0.3,
  x: 0.92,
  zFront: -1.55,
  zRear: 1.55,
  /** 懸吊上方掛點的本地 Y */
  mountY: 0.8,
} as const;

/** 四個車輪：0 左前、1 右前、2 左後、3 右後 */
export const WHEELS = [
  { x: -WHEEL.x, z: WHEEL.zFront, front: true, name: 'wheel_fl' },
  { x: WHEEL.x, z: WHEEL.zFront, front: true, name: 'wheel_fr' },
  { x: -WHEEL.x, z: WHEEL.zRear, front: false, name: 'wheel_rl' },
  { x: WHEEL.x, z: WHEEL.zRear, front: false, name: 'wheel_rr' },
] as const;

export const DRIVER_SEAT = {
  /** 座椅中心（地板上） */
  x: -0.45,
  z: 0.0,
  /** 坐姿時玩家腳底位置（用於攝影機：眼高 = y + SEATED_EYE_HEIGHT + 座墊高） */
  cushionY: 0.95,
  /** 方向盤中心 */
  wheelX: -0.45,
  wheelY: 1.42,
  wheelZ: -0.62,
  /** 離座後放回的位置（座椅右側走道） */
  exitX: 0.2,
  exitZ: 0.05,
} as const;

/** 倒數期間的出生點（內層） */
export const SPAWN_POINTS = [
  { x: 0.25, z: 0.35 },
  { x: 0.45, z: 0.75 },
  { x: -0.4, z: 0.95 },
] as const;

/**
 * 抓握點（手的位置，車輛本地座標）【規格】車頂行李架、車門把手、後車廂邊框、引擎蓋前緣。
 * 站立位置與抓握點的水平距離 ≤ GRIP.RANGE、高度差 ≤ GRIP.REACH_Y 才抓得到。
 */
export interface GripPoint {
  kind: 'rack' | 'door' | 'trunk' | 'hood';
  x: number;
  y: number;
  z: number;
}
export const GRIP_POINTS: readonly GripPoint[] = [
  ...[-0.86, 0.86].flatMap((x) => [-0.1, 0.45, 1.05].map((z) => ({ kind: 'rack' as const, x, y: 2.55, z }))),
  ...[-0.9, 0.9].flatMap((x) => [-0.45, 0.55].map((z) => ({ kind: 'door' as const, x, y: 1.35, z }))),
  ...[-0.9, 0.9].flatMap((x) => [1.8, 2.15].map((z) => ({ kind: 'trunk' as const, x, y: 1.45, z }))),
  { kind: 'trunk', x: 0.25, y: 1.35, z: 2.3 },
  ...[-0.6, 0, 0.6].map((x) => ({ kind: 'hood' as const, x, y: 1.26, z: -2.24 })),
];

/** 被甩飛逾時：重生在後座 */
export const RESPAWN_POINT = { x: 0.35, z: 0.85 } as const;
/** 自行爬回或被救回：放在後車廂貨台尾端 */
export const RETURN_POINT = { x: 0.15, z: 2.05 } as const;
/** 安全繩掛點（車尾拖車勾） */
export const TETHER_HITCH = { x: 0, y: 0.62, z: 2.36 } as const;

/** 車體碰撞檢查點（護欄、地面），本地座標 */
export const BODY_CORNERS = [
  { x: -1.0, y: 0.55, z: -2.35 },
  { x: 1.0, y: 0.55, z: -2.35 },
  { x: -1.0, y: 0.55, z: 2.3 },
  { x: 1.0, y: 0.55, z: 2.3 },
  { x: -1.0, y: 0.55, z: 0 },
  { x: 1.0, y: 0.55, z: 0 },
] as const;

export const BODY_BOTTOM = [
  { x: -0.95, y: CAR.bodyBottomY, z: -2.3 },
  { x: 0.95, y: CAR.bodyBottomY, z: -2.3 },
  { x: -0.95, y: CAR.bodyBottomY, z: 2.25 },
  { x: 0.95, y: CAR.bodyBottomY, z: 2.25 },
] as const;

/**
 * 可損壞零件清單（規格第 05 節）。每一項在 3D 模型中都是獨立節點。
 * Phase 2 起伺服器為每個零件保存狀態與指紋。
 */
export const PART_IDS = [
  'shell', 'door_fl', 'door_fr', 'door_rl', 'door_rr', 'window_l', 'window_r',
  'windshield_front', 'windshield_rear', 'hood', 'trunk_lid',
  'tire_fl', 'tire_fr', 'tire_rl', 'tire_rr', 'rim_fl', 'rim_fr', 'rim_rl', 'rim_rr',
  'chassis', 'roof', 'roof_rack', 'headlight_l', 'headlight_r', 'taillight_l', 'taillight_r',
  'driver_seat', 'dashboard', 'steering_wheel', 'rear_bench', 'engine',
  'suspension_fl', 'suspension_fr', 'suspension_rl', 'suspension_rr', 'battery', 'nitro', 'exhaust', 'toolbox', 'ladder',
] as const;
export type PartId = typeof PART_IDS[number];

// ─────────────────────────────── 可行走區域 ───────────────────────────────

export const LAYER_INTERIOR = 0;
export const LAYER_EXTERIOR = 1;
export const LAYER_COUNT = 2;

export interface WalkZone {
  id: number;
  name: string;
  layer: number;
  x0: number; x1: number; z0: number; z1: number;
  /** 高度：在 z0 處為 y0，z1 處為 y1（相等時為平面） */
  y0: number; y1: number;
  speedMul: number;
  /** 是否為車外（Phase 2：車外邊緣可能被甩飛） */
  exterior: boolean;
}

const zoneDefs: Omit<WalkZone, 'id'>[] = [
  // 內層
  { name: 'cabin', layer: LAYER_INTERIOR, x0: -0.9, x1: 0.9, z0: -0.85, z1: CAR.cabinStepZ0, y0: CAR.floorY, y1: CAR.floorY, speedMul: 1, exterior: false },
  { name: 'cabin_step', layer: LAYER_INTERIOR, x0: -0.9, x1: 0.9, z0: CAR.cabinStepZ0, z1: CAR.cabinStepZ1, y0: CAR.floorY, y1: CAR.trunkFloorY, speedMul: 0.7, exterior: false },
  { name: 'trunk', layer: LAYER_INTERIOR, x0: -0.9, x1: 0.9, z0: CAR.cabinStepZ1, z1: CAR.trunkRearZ, y0: CAR.trunkFloorY, y1: CAR.trunkFloorY, speedMul: 1, exterior: false },
  // 外層
  { name: 'ladder_landing', layer: LAYER_EXTERIOR, x0: -0.9, x1: 0.9, z0: CAR.ladderBottomZ, z1: CAR.trunkRearZ, y0: CAR.trunkFloorY, y1: CAR.trunkFloorY, speedMul: 1, exterior: false },
  { name: 'ladder', layer: LAYER_EXTERIOR, x0: CAR.ladderX0, x1: CAR.ladderX1, z0: CAR.roofRearZ, z1: CAR.ladderBottomZ, y0: CAR.roofY, y1: CAR.trunkFloorY, speedMul: 0.55, exterior: true },
  { name: 'roof', layer: LAYER_EXTERIOR, x0: -0.92, x1: 0.92, z0: CAR.windshieldTopZ, z1: CAR.roofRearZ, y0: CAR.roofY, y1: CAR.roofY, speedMul: 1, exterior: true },
  { name: 'windshield', layer: LAYER_EXTERIOR, x0: -0.9, x1: 0.9, z0: CAR.windshieldBottomZ, z1: CAR.windshieldTopZ, y0: CAR.hoodY, y1: CAR.roofY, speedMul: 0.6, exterior: true },
  { name: 'hood', layer: LAYER_EXTERIOR, x0: -0.95, x1: 0.95, z0: CAR.hoodFrontZ, z1: CAR.windshieldBottomZ, y0: CAR.hoodY, y1: CAR.hoodY, speedMul: 1, exterior: true },
];

/** 設計上相連的區域：彼此的格子在碰撞膨脹時視為相容（例如梯子底部與平台） */
const zoneLinks: [string, string][] = [
  ['cabin', 'cabin_step'], ['cabin_step', 'trunk'], ['trunk', 'ladder_landing'],
  ['ladder_landing', 'ladder'], ['ladder', 'roof'], ['roof', 'windshield'], ['windshield', 'hood'],
];

/** 內層障礙物（不可站立） */
const interiorObstacles = [
  // 駕駛座（含椅背）
  { x0: -0.74, x1: -0.16, z0: -0.32, z1: 0.3 },
  // 後輪拱凸出斜階兩側
  { x0: 0.72, x1: 0.9, z0: 1.13, z1: CAR.cabinStepZ1 },
  { x0: -0.9, x1: -0.72, z0: 1.13, z1: CAR.cabinStepZ1 },
  // 梯子底座（梯子屬於外層）
  { x0: CAR.ladderX0, x1: CAR.ladderX1, z0: CAR.roofRearZ, z1: CAR.trunkRearZ },
];

export const WALK_ZONES: WalkZone[] = zoneDefs.map((z, i) => ({ ...z, id: i }));

const linked: boolean[][] = WALK_ZONES.map(() => WALK_ZONES.map(() => false));
for (const [a, b] of zoneLinks) {
  const ia = WALK_ZONES.findIndex((z) => z.name === a);
  const ib = WALK_ZONES.findIndex((z) => z.name === b);
  linked[ia][ib] = linked[ib][ia] = true;
}

export function zoneByName(name: string): WalkZone {
  const z = WALK_ZONES.find((zz) => zz.name === name);
  if (!z) throw new Error('unknown zone ' + name);
  return z;
}

export function zoneHeightAt(zone: WalkZone, z: number): number {
  if (zone.y0 === zone.y1) return zone.y0;
  let t = (z - zone.z0) / (zone.z1 - zone.z0);
  if (t < 0) t = 0;
  if (t > 1) t = 1;
  return zone.y0 + (zone.y1 - zone.y0) * t;
}

// 格點：0.05 m
export const GRID = {
  cell: 0.05,
  x0: -1.1,
  z0: -2.5,
  nx: 44,
  nz: 100,
} as const;

/** raw[layer][cell] = zone id 或 -1 */
const raw: Int16Array[] = [];
/** standable[layer][cell] = 玩家中心可站立（已考慮碰撞半徑） */
const standable: Uint8Array[] = [];

function cellIndex(ix: number, iz: number): number {
  return iz * GRID.nx + ix;
}
function cellCenterX(ix: number): number { return GRID.x0 + (ix + 0.5) * GRID.cell; }
function cellCenterZ(iz: number): number { return GRID.z0 + (iz + 0.5) * GRID.cell; }

function buildWalkGrid(): void {
  const n = GRID.nx * GRID.nz;
  for (let l = 0; l < LAYER_COUNT; l++) {
    raw[l] = new Int16Array(n).fill(-1);
    standable[l] = new Uint8Array(n);
  }
  for (let iz = 0; iz < GRID.nz; iz++) {
    for (let ix = 0; ix < GRID.nx; ix++) {
      const x = cellCenterX(ix), z = cellCenterZ(iz);
      for (const zone of WALK_ZONES) {
        if (x >= zone.x0 && x <= zone.x1 && z >= zone.z0 && z <= zone.z1) {
          raw[zone.layer][cellIndex(ix, iz)] = zone.id;
        }
      }
      for (const o of interiorObstacles) {
        if (x >= o.x0 && x <= o.x1 && z >= o.z0 && z <= o.z1) raw[LAYER_INTERIOR][cellIndex(ix, iz)] = -1;
      }
    }
  }
  // 膨脹：玩家中心所在格要可站，且半徑內每一格在任一層有「高度相容」的表面
  const r = PLAYER.RADIUS;
  const rc = Math.ceil(r / GRID.cell);
  const tol = 0.3;
  for (let l = 0; l < LAYER_COUNT; l++) {
    for (let iz = 0; iz < GRID.nz; iz++) {
      for (let ix = 0; ix < GRID.nx; ix++) {
        const id = raw[l][cellIndex(ix, iz)];
        if (id < 0) continue;
        const zone = WALK_ZONES[id];
        let ok = true;
        for (let dz = -rc; dz <= rc && ok; dz++) {
          for (let dx = -rc; dx <= rc && ok; dx++) {
            if ((dx * dx + dz * dz) * GRID.cell * GRID.cell > r * r + 1e-9) continue;
            const jx = ix + dx, jz = iz + dz;
            if (jx < 0 || jz < 0 || jx >= GRID.nx || jz >= GRID.nz) { ok = false; break; }
            const j = cellIndex(jx, jz);
            const expected = zoneHeightAt(zone, cellCenterZ(jz));
            let found = false;
            for (let l2 = 0; l2 < LAYER_COUNT; l2++) {
              const id2 = raw[l2][j];
              if (id2 < 0) continue;
              if (id2 === id || linked[id][id2]) { found = true; break; }
              const h2 = zoneHeightAt(WALK_ZONES[id2], cellCenterZ(jz));
              if (Math.abs(h2 - expected) <= tol) { found = true; break; }
            }
            if (!found) ok = false;
          }
        }
        standable[l][cellIndex(ix, iz)] = ok ? 1 : 0;
      }
    }
  }
}
buildWalkGrid();

/** 查詢 (x, z) 在指定層是否可站立；可站立時回傳區域，否則 null */
export function standZone(layer: number, x: number, z: number): WalkZone | null {
  const ix = Math.floor((x - GRID.x0) / GRID.cell);
  const iz = Math.floor((z - GRID.z0) / GRID.cell);
  if (ix < 0 || iz < 0 || ix >= GRID.nx || iz >= GRID.nz) return null;
  const c = cellIndex(ix, iz);
  if (!standable[layer][c]) return null;
  return WALK_ZONES[raw[layer][c]];
}

/** 偵錯與測試用：可站立格數 */
export function standableCellCount(layer: number): number {
  let n = 0;
  for (const v of standable[layer]) n += v;
  return n;
}
