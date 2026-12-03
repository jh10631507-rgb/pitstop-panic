/**
 * 貼圖圖集配置：上 62.5% 為「外殼環繞烤漆圖」（u＝沿車殼平面周長，v＝高度），
 * 下 37.5% 為各材質分區（內牆、地板、車頂、底盤、橡膠、金屬、燈殼、裙板）。
 * 條紋只依高度 y 決定，所以任何曲面/板件只要共用 v(y) 就會自動連續、不會 UV 拉伸。
 */
import { SH, frontDepth, xcFront, xcRear, zcRear } from './layout.ts';
import type { V2 } from './geomKit.ts';

/* ---------- 周長 u 映射（CCW：右側→右前角→前→左前角→左側→左後角→後→右後角） ---------- */
const Z_EDGE_REF = SH.zFront; // 側面前緣在下段為 zFront-Rf
const sideLen = Z_EDGE_REF - SH.Rf - zcRear;
const cornerF = (SH.Rf * Math.PI) / 2;
const cornerR = (SH.Rr * Math.PI) / 2;
const frontLen = 2 * xcFront;
const rearLen = 2 * xcRear;
export const TOTAL = 2 * sideLen + 2 * cornerF + 2 * cornerR + frontLen + rearLen;

export const ATLAS = Object.freeze({
  size: 1024,
  paintV0: 0.375,
  /** 彩繪區高度 = 彩繪高度 / 周長（u、v 每公尺 UV 增量相等 → 貼圖方格等向、無拉伸）。 */
  paintV1: 0.375 + 4.5 / TOTAL,
  paintY0: 0.3,
  paintY1: 4.8,
});


export type TileName = 'interior' | 'floor' | 'roof' | 'under' | 'rubber' | 'metal' | 'housing' | 'skirt';
/** [u0,v0,u1,v1] */
export const TILES: Record<TileName, [number, number, number, number]> = {
  interior: [0.0, 0.25, 0.5, 0.375],
  floor: [0.5, 0.25, 1.0, 0.375],
  roof: [0.0, 0.125, 0.5, 0.25],
  under: [0.5, 0.125, 1.0, 0.25],
  rubber: [0.0, 0.0, 0.25, 0.125],
  metal: [0.25, 0.0, 0.5, 0.125],
  housing: [0.5, 0.0, 0.75, 0.125],
  skirt: [0.75, 0.0, 1.0, 0.125],
};

const INSET = 0.006;
export function tileUV(name: TileName, s: number, t: number): V2 {
  const [u0, v0, u1, v1] = TILES[name];
  const cs = Math.min(1, Math.max(0, s));
  const ct = Math.min(1, Math.max(0, t));
  return [u0 + INSET * (u1 - u0) + cs * (u1 - u0) * (1 - 2 * INSET), v0 + INSET * (v1 - v0) + ct * (v1 - v0) * (1 - 2 * INSET)];
}

export function paintV(y: number): number {
  const t = (y - ATLAS.paintY0) / (ATLAS.paintY1 - ATLAS.paintY0);
  const v = ATLAS.paintV0 + t * (ATLAS.paintV1 - ATLAS.paintV0);
  return Math.min(ATLAS.paintV1 - 0.002, Math.max(ATLAS.paintV0 + 0.002, v));
}

export const SEG = Object.freeze({
  R: { s0: 0, len: sideLen },
  FR: { s0: sideLen, len: cornerF },
  F: { s0: sideLen + cornerF, len: frontLen },
  FL: { s0: sideLen + cornerF + frontLen, len: cornerF },
  L: { s0: sideLen + 2 * cornerF + frontLen, len: sideLen },
  RL: { s0: 2 * sideLen + 2 * cornerF + frontLen, len: cornerR },
  B: { s0: 2 * sideLen + 2 * cornerF + frontLen + cornerR, len: rearLen },
  RR: { s0: 2 * sideLen + 2 * cornerF + frontLen + cornerR + rearLen, len: cornerR },
  total: TOTAL,
});

const zEdge = (y: number): number => SH.zFront - frontDepth(y) - SH.Rf;

/** 側面板：z,y → u。右側 z 由後向前遞增；左側由前向後。 */
export function uSide(side: 'L' | 'R', z: number, y: number): number {
  const f = (z - zcRear) / (zEdge(y) - zcRear);
  if (side === 'R') return (SEG.R.s0 + f * SEG.R.len) / TOTAL;
  return (SEG.L.s0 + (1 - f) * SEG.L.len) / TOTAL;
}
/** 轉角：theta 0..π/2 為「側面→正面」。which: 'FR','FL','RL','RR'。 */
export function uCorner(which: 'FR' | 'FL' | 'RL' | 'RR', frac: number): number {
  const seg = SEG[which];
  return (seg.s0 + frac * seg.len) / TOTAL;
}
export function uFront(x: number): number {
  return (SEG.F.s0 + ((xcFront - x) / frontLen) * SEG.F.len) / TOTAL;
}
export function uRear(x: number): number {
  return (SEG.B.s0 + ((x + xcRear) / rearLen) * SEG.B.len) / TOTAL;
}

/** 反查（給貼圖繪製）：u → 區段與位置。 */
export function columnInfo(u: number): { seg: string; z?: number; x?: number } {
  const s = ((u % 1) + 1) % 1 * TOTAL;
  const find = (k: keyof typeof SEG): boolean => k !== 'total' && s >= SEG[k].s0 && s < SEG[k].s0 + SEG[k].len;
  const yRef = 1.5;
  if (find('R')) return { seg: 'R', z: zcRear + ((s - SEG.R.s0) / SEG.R.len) * (zEdge(yRef) - zcRear) };
  if (find('L')) return { seg: 'L', z: zcRear + (1 - (s - SEG.L.s0) / SEG.L.len) * (zEdge(yRef) - zcRear) };
  if (find('F')) return { seg: 'F', x: xcFront - ((s - SEG.F.s0) / SEG.F.len) * frontLen };
  if (find('B')) return { seg: 'B', x: -xcRear + ((s - SEG.B.s0) / SEG.B.len) * rearLen };
  for (const k of ['FR', 'FL', 'RL', 'RR'] as const) if (find(k)) return { seg: k };
  return { seg: 'RR' };
}
