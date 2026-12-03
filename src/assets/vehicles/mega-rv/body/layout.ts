/**
 * 車身佈局：車殼輪廓、前擋風輪廓、開口、輪拱的單一來源（單位公尺）。
 * 位置依監工鎖定的 landmarks.json（zn 由車頭起算 / 殼體長 11.60）換算。
 */
import { VEHICLE_DIMENSIONS as D, DERIVED } from '../VehicleDimensions.ts';
import type { V2 } from './geomKit.ts';

export const SH = Object.freeze({
  halfW: 1.38,
  wall: 0.07,
  trim: 0.02,
  zFront: DERIVED.shellHalfLength, // 5.80（前下殼面）
  zRear: -DERIVED.shellHalfLength,
  Rf: 0.35,
  Rr: 0.5,
  yBot: D.groundClearance, // 0.38
  ySkirtTop: D.floorHeight, // 0.65
  yWall: 2.76,
  yFrontTop: 2.925,
  yDeck: D.roofDeckHeight,
  yCeil: DERIVED.ceilingUnderY, // 2.70
  yFloorBottom: 0.53,
  deckInsetSide: 0.24,
  deckInsetRear: 0.46,
  /** 擋風後傾（自垂直）tanτ。 */
  windshieldTan: 0.74,
  skirtOut: 0.02, // 裙板外凸到 1.40
});

/** 前面板相對 zFront 的後退量 D'(y)（鎖定輪廓：下半近垂直、擋風約 36.5° 後傾）。 */
/** 擋風玻璃底緣相對前殼面的後退量（landmarks：底 zn≈0.007、頂角 zn≈0.072，兩者同時 ≤0.012）。 */
export const WS_BASE_DEPTH = 0.17;
const FRONT_PTS: [number, number][] = [
  [SH.yBot, 0],
  [1.35, 0],
  [1.86, WS_BASE_DEPTH],
  [SH.yFrontTop, WS_BASE_DEPTH + (SH.yFrontTop - 1.86) * SH.windshieldTan],
];
export function frontDepth(y: number): number {
  const p = FRONT_PTS;
  if (y <= p[0]![0]) return p[0]![1];
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1]!;
    const b = p[i]!;
    if (y <= b[0] || i === p.length - 1) return a[1] + ((y - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  }
  return 0;
}
export const zFrontAt = (y: number): number => SH.zFront - frontDepth(y);
/** 前轉角圓心 z（隨高度後移）。 */
export const zcFront = (y: number): number => zFrontAt(y) - SH.Rf;
export const zcRear = SH.zRear + SH.Rr;
export const xcFront = SH.halfW - SH.Rf;
export const xcRear = SH.halfW - SH.Rr;

export const FRONT_BREAKS = [SH.yBot, 1.35, 1.86] as const;
export const TAU = Math.atan(SH.windshieldTan);

/** 輪拱（以輪心為準）。 */
export const ARCH = Object.freeze({
  r: 0.6,
  centerY: D.tireRadius,
  /** 在 y=0.65 的半弦長。 */
  chord: Math.sqrt(0.6 * 0.6 - (D.floorHeight - D.tireRadius) ** 2),
  flare: 0.06,
  tubInnerX: { front: 0.74, rear: 0.92 },
  tubWall: 0.04,
});
export const ARCH_Z = { front: D.frontAxleZ, rear: D.rearAxleZ } as const;

export type Side = 'L' | 'R';
export const sideSign = (s: Side): 1 | -1 => (s === 'R' ? 1 : -1);

export interface WindowDef {
  id: string;
  mount: string;
  side: Side | 'LR';
  poly: V2[]; // (z,y) 角點，CCW，尚未圓角
  radius: number;
}

const rect = (z0: number, z1: number, y0: number, y1: number): V2[] => [
  [z0, y0],
  [z1, y0],
  [z1, y1],
  [z0, y1],
];

/** 駕駛艙側窗：上緣隨 A 柱傾斜。 */
const CAB: V2[] = [
  [3.25, 1.69],
  [5.2, 1.69],
  [4.62, 2.55],
  [3.25, 2.55],
];

export const SIDE_WINDOWS: WindowDef[] = [
  { id: 'Driver', mount: 'DriverWindowMount', side: 'L', poly: CAB, radius: 0.06 },
  { id: 'Passenger', mount: 'PassengerWindowMount', side: 'R', poly: CAB, radius: 0.06 },
  { id: 'Living_L', mount: 'LivingWindowMount_L', side: 'L', poly: rect(0.556, 2.69, 1.75, 2.48), radius: 0.1 },
  { id: 'Living_R', mount: 'LivingWindowMount_R', side: 'R', poly: rect(-0.45, 1.75, 1.75, 2.48), radius: 0.1 },
  { id: 'Kitchen', mount: 'KitchenWindowMount', side: 'L', poly: rect(-1.75, -0.25, 1.75, 2.48), radius: 0.1 },
  { id: 'Cargo_L', mount: 'CargoWindowMount_L', side: 'L', poly: rect(-4.9, -2.87, 1.84, 2.47), radius: 0.1 },
  { id: 'Cargo_R', mount: 'CargoWindowMount_R', side: 'R', poly: rect(-4.9, -2.87, 1.84, 2.47), radius: 0.1 },
];

/** 右側乘客門洞（底部開放到 y=0.65）。 */
export const DOOR = Object.freeze({
  z0: 1.98,
  z1: 2.92, // 淨寬 0.94（≥0.90，留量測餘裕）
  y0: D.floorHeight,
  y1: D.floorHeight + D.doorHeight + 0.02, // 2.62：淨高 1.97
  radius: 0.12,
});

/** 外部儲物艙門凹槽（淺凹，預留艙門接縫）。 */
export const HATCH = Object.freeze({ z0: -4.9, z1: -3.3, y0: 0.74, y1: 1.12, depth: 0.03, radius: 0.05 });

/** 車頂梯口（車內梯）。 */
export const ROOF_HATCH = Object.freeze({ x0: -1.02, x1: -0.22, z0: 2.0, z1: 2.9, radius: 0.08 });

/** 前擋風玻璃開口（在傾斜面板局部座標 x,t；t 自 y=1.86 沿坡面量起）。 */
export const WINDSHIELD = Object.freeze({
  halfW: 0.93,
  /** 中央立柱半寬（柱寬 0.12 m ≥ 0.08）：左右各一片玻璃開口。 */
  pillarHalf: 0.06,
  tBottom: 0.05,
  tTop: 0.9, // 坡面長 ≈1.32
  radius: 0.17,
});

/** 前下面板凹槽（水箱護罩、頭燈、方向燈）：(x0,x1,y0,y1)。 */
export const FRONT_POCKETS = {
  grille: [-0.45, 0.45, 0.58, 1.12],
  headL: [-0.93, -0.58, 0.78, 1.1],
  headR: [0.58, 0.93, 0.78, 1.1],
  indL: [-0.92, -0.6, 0.55, 0.68],
  indR: [0.6, 0.92, 0.55, 0.68],
} as const;

/** 後面板：後窗與尾燈凹槽。 */
export const REAR_WINDOW = Object.freeze({ x0: -0.14, x1: 0.7, y0: 1.65, y1: 2.45, radius: 0.1 });
export const REAR_POCKETS = {
  tailL: [-0.86, -0.52, 0.55, 0.9],
  tailR: [0.52, 0.86, 0.55, 0.9],
} as const;

/** 條紋高度（鎖定地標換算）：前段/後段，兩帶，斜切階梯 z 範圍。 */
export const STRIPES = Object.freeze({
  front: { main: [1.206, 1.41], second: [1.017, 1.173] },
  rear: { main: [1.395, 1.59], second: [1.191, 1.353] },
  stepZ: [0.23, -0.6] as [number, number],
  roofTrim: [2.82, 2.865],
});

export const FLOOR = Object.freeze({ yTop: D.floorHeight, thick: D.floorHeight - SH.yFloorBottom });
export const TUB = Object.freeze({ clear: 0.04 });
