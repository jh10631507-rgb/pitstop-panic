/**
 * D-R01-008：整車後處理「分段線性」變形（先沿節點平面切開三角形，再移動頂點 → 每一格仍為平面、跨 mesh 邊保持共線）。
 *  1. 前臉平面圖外凸：z' = z + b0·(1−(x/1.03)²)·w(z)，|x|<1.03 且 z 位於前段（w 由 4.0 m 漸變至 4.9 m）。
 *  2. 側面內收（taper）：x' = x·s(y)，y 0.65→2.9 內收 0.045 m（車殼最寬 2.80 仍在 y≤0.65 的裙板）。
 *  3. 下緣圓角：y 0.38→0.38+r 以四分之一圓內收 r（前視輪廓兩下角、裙板與車角）。
 */
import type { Acc } from './geomKit.ts';

export const WARP = Object.freeze({
  bulge: 0.11,
  bulgeHalfW: 1.03,
  zRamp0: 4.5,
  zRamp1: 4.9,
  taper: 0.055,
  taperY0: 0.53,
  taperY1: 3.0,
  filletR: 0.15,
  /** 水平方向圓角半徑（略大於垂直方向，使量測得到的內收 ≥0.15 m）。 */
  filletA: 0.158,
  y0: 0.38,
  halfW: 1.4,
  /** 下緣圓角只作用於 |x| ≥ 此值（側面、裙板、前後轉角）。 */
  filletX: 1.03,
});

const NX = 4;
export const X_NODES: number[] = Array.from({ length: NX + 1 }, (_, i) => -WARP.bulgeHalfW + (2 * WARP.bulgeHalfW * i) / NX);
const FIL_N = 2;
const filletPts: [number, number][] = Array.from({ length: FIL_N + 1 }, (_, i) => {
  const a = (i / FIL_N) * (Math.PI / 2);
  return [WARP.y0 + WARP.filletR * (1 - Math.cos(a)), WARP.filletA * (1 - Math.sin(a))] as [number, number];
});
export const Y_NODES: number[] = filletPts.slice(1).map((p) => p[0]);
export const Z_NODES: number[] = [WARP.zRamp0, WARP.zRamp1];

/** 中央 |x|≤0.515 平坦前凸，兩側線性收回到轉角起點（分段線性；節點即切割平面）。 */
const bAt = (x: number): number => {
  const ax = Math.abs(x);
  const x1 = WARP.bulgeHalfW / 2;
  return WARP.bulge * Math.min(1, Math.max(0, (WARP.bulgeHalfW - ax) / (WARP.bulgeHalfW - x1)));
};
const bPL = (x: number): number => {
  const ax = Math.abs(x);
  if (ax >= WARP.bulgeHalfW) return 0;
  const step = (2 * WARP.bulgeHalfW) / NX;
  const k = Math.floor((x + WARP.bulgeHalfW) / step);
  const x0 = -WARP.bulgeHalfW + k * step;
  const t = (x - x0) / step;
  return bAt(x0) * (1 - t) + bAt(x0 + step) * t;
};
const wZ = (z: number): number => Math.min(1, Math.max(0, (z - WARP.zRamp0) / (WARP.zRamp1 - WARP.zRamp0)));
/** 下緣圓角內收量（分段線性）。 */
function filletOff(y: number): number {
  if (y <= filletPts[0]![0]) return filletPts[0]![1];
  for (let i = 1; i < filletPts.length; i++) {
    const a = filletPts[i - 1]!;
    const b = filletPts[i]!;
    if (y <= b[0]) return a[1] + ((y - a[0]) / (b[0] - a[0])) * (b[1] - a[1]);
  }
  return 0;
}
const taperOff = (y: number): number => WARP.taper * Math.max(0, (y - WARP.taperY0) / (WARP.taperY1 - WARP.taperY0));
export function warpPoint(p: readonly [number, number, number]): [number, number, number] {
  const [x, y, z] = p;
  const tp = taperOff(y) * Math.min(1, Math.max(0, (Math.abs(x) - 1.31) / 0.07));
  const xr = z > 0 ? WARP.filletX : 0.9;
  const ramp = Math.min(1, Math.max(0, (Math.abs(x) - xr) / (1.38 - xr)));
  const off = ramp > 0 ? filletOff(y) * ramp : 0;
  return [x - Math.sign(x) * (off + tp), y, z + bPL(x) * wZ(z)];
}

/** 以中央差分求 Jacobian，轉換法線（J^-T）。 */
function warpNormal(p: readonly [number, number, number], n: readonly [number, number, number]): [number, number, number] {
  const h = 1e-4;
  const cols: [number, number, number][] = [];
  for (let k = 0; k < 3; k++) {
    const a: [number, number, number] = [p[0], p[1], p[2]];
    const b: [number, number, number] = [p[0], p[1], p[2]];
    a[k] += h;
    b[k] -= h;
    const wa = warpPoint(a);
    const wb = warpPoint(b);
    cols.push([(wa[0] - wb[0]) / (2 * h), (wa[1] - wb[1]) / (2 * h), (wa[2] - wb[2]) / (2 * h)]);
  }
  // J = [c0 c1 c2]（列）；n' = J^-T n = (c1×c2, c2×c0, c0×c1)·n / det
  const [c0, c1, c2] = cols as [[number, number, number], [number, number, number], [number, number, number]];
  const cr = (u: number[], v: number[]): number[] => [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  const r0 = cr(c1, c2);
  const r1 = cr(c2, c0);
  const r2 = cr(c0, c1);
  const out: [number, number, number] = [
    r0[0]! * n[0] + r1[0]! * n[1] + r2[0]! * n[2],
    r0[1]! * n[0] + r1[1]! * n[1] + r2[1]! * n[2],
    r0[2]! * n[0] + r1[2]! * n[1] + r2[2]! * n[2],
  ];
  const l = Math.hypot(out[0], out[1], out[2]) || 1;
  return [out[0] / l, out[1] / l, out[2] / l];
}

/** 沿平面 axis=c 切開 acc 的三角形（共用邊以排序後端點計算交點 → 鄰接三角形得到相同分點）。 */
function cutAxis(acc: Acc, axis: 0 | 1 | 2, c: number, inRegion: (tri: number[][]) => boolean): void {
  const eps = 1e-6;
  const vcount = acc.pos.length / 3;
  const getV = (i: number): number[] => [acc.pos[i * 3]!, acc.pos[i * 3 + 1]!, acc.pos[i * 3 + 2]!, acc.nrm[i * 3]!, acc.nrm[i * 3 + 1]!, acc.nrm[i * 3 + 2]!, acc.uv[i * 2]!, acc.uv[i * 2 + 1]!];
  const push = (v: number[]): number => {
    acc.pos.push(v[0]!, v[1]!, v[2]!);
    const l = Math.hypot(v[3]!, v[4]!, v[5]!) || 1;
    acc.nrm.push(v[3]! / l, v[4]! / l, v[5]! / l);
    acc.uv.push(v[6]!, v[7]!);
    return acc.pos.length / 3 - 1;
  };
  void vcount;
  const newIdx: number[] = [];
  const key = (v: number[]): string => `${v[0]!.toFixed(7)},${v[1]!.toFixed(7)},${v[2]!.toFixed(7)}`;
  const mid = (A: number[], B: number[]): number[] => {
    // 排序端點 → 與鄰接三角形一致
    const swap = key(A) > key(B);
    const P = swap ? B : A;
    const Q = swap ? A : B;
    const t = (c - P[axis]!) / (Q[axis]! - P[axis]!);
    const r = P.map((v, i) => v + (Q[i]! - v) * t);
    r[axis] = c;
    return r;
  };
  for (let t = 0; t < acc.idx.length; t += 3) {
    const ia = [acc.idx[t]!, acc.idx[t + 1]!, acc.idx[t + 2]!];
    const V = ia.map(getV);
    const d = V.map((v) => v[axis]! - c);
    const neg = d.some((x) => x < -eps);
    const pos = d.some((x) => x > eps);
    if (!(neg && pos) || !inRegion(V)) {
      newIdx.push(ia[0]!, ia[1]!, ia[2]!);
      continue;
    }
    // Sutherland–Hodgman：分為負側/正側兩個多邊形
    const sides: number[][][] = [[], []];
    for (let i = 0; i < 3; i++) {
      const A = V[i]!;
      const B = V[(i + 1) % 3]!;
      const dA = d[i]!;
      const dB = d[(i + 1) % 3]!;
      const sA = dA < -eps ? 0 : dA > eps ? 1 : -1;
      const sB = dB < -eps ? 0 : dB > eps ? 1 : -1;
      if (sA === -1) { sides[0]!.push(A); sides[1]!.push(A); } else sides[sA]!.push(A);
      if ((sA === 0 && sB === 1) || (sA === 1 && sB === 0)) {
        const M = mid(A, B);
        sides[0]!.push(M);
        sides[1]!.push(M);
      }
    }
    for (const poly of sides) {
      if (poly.length < 3) continue;
      const ids = poly.map(push);
      for (let k = 1; k + 1 < ids.length; k++) newIdx.push(ids[0]!, ids[k]!, ids[k + 1]!);
    }
  }
  acc.idx = newIdx;
}

export function warpParts(parts: Record<string, Acc>, subdivide: boolean): void {
  const overlapsX = (V: number[][]): boolean => Math.max(...V.map((v) => v[0]!)) > -WARP.bulgeHalfW + 1e-6 && Math.min(...V.map((v) => v[0]!)) < WARP.bulgeHalfW - 1e-6;
  const front = (V: number[][]): boolean => overlapsX(V) && V.some((v) => v[2]! > WARP.zRamp0 - 1e-6);
  for (const acc of Object.values(parts)) {
    if (subdivide) {
      for (const xc of X_NODES) cutAxis(acc, 0, xc, front);
      for (const zc of Z_NODES) cutAxis(acc, 2, zc, (V) => overlapsX(V));
      for (const yc of Y_NODES) cutAxis(acc, 1, yc, (V) => V.some((v) => Math.abs(v[0]!) > 0.9 + 1e-4));
    }
    for (let i = 0; i < acc.pos.length / 3; i++) {
      const p: [number, number, number] = [acc.pos[i * 3]!, acc.pos[i * 3 + 1]!, acc.pos[i * 3 + 2]!];
      const n: [number, number, number] = [acc.nrm[i * 3]!, acc.nrm[i * 3 + 1]!, acc.nrm[i * 3 + 2]!];
      const w = warpPoint(p);
      const wn = warpNormal(p, n);
      acc.pos[i * 3] = w[0];
      acc.pos[i * 3 + 1] = w[1];
      acc.pos[i * 3 + 2] = w[2];
      acc.nrm[i * 3] = wn[0];
      acc.nrm[i * 3 + 1] = wn[1];
      acc.nrm[i * 3 + 2] = wn[2];
    }
  }
}

/** 前臉外凸量（x 處，z≥4.9 區段）。 */
export const frontBulgeAt = (x: number): number => bPL(x);
