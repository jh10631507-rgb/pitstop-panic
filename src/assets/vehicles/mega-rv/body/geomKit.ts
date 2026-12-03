/**
 * 程序化幾何工具：平面板件擠出（含貫穿開口與凹槽）、格網曲面、圓角矩形輪廓。
 * 全部手動產生頂點/法線/UV/索引，不使用 DoubleSide，三角形繞向依指定法線自動校正。
 */
import * as THREE from 'three';

export type V2 = [number, number];
export type V3 = [number, number, number];

export interface Acc {
  pos: number[];
  nrm: number[];
  uv: number[];
  idx: number[];
}

export const newAcc = (): Acc => ({ pos: [], nrm: [], uv: [], idx: [] });

export function accTriCount(a: Acc): number {
  return a.idx.length / 3;
}

export function accToGeometry(a: Acc): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  g.setIndex(a.idx);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export function accAppend(dst: Acc, src: Acc): void {
  const base = dst.pos.length / 3;
  for (const v of src.pos) dst.pos.push(v);
  for (const v of src.nrm) dst.nrm.push(v);
  for (const v of src.uv) dst.uv.push(v);
  for (const i of src.idx) dst.idx.push(i + base);
}

export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const norm = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** 加入一個頂點，回傳索引。 */
function pushVert(acc: Acc, p: V3, n: V3, uv: V2): number {
  const i = acc.pos.length / 3;
  acc.pos.push(p[0], p[1], p[2]);
  acc.nrm.push(n[0], n[1], n[2]);
  acc.uv.push(uv[0], uv[1]);
  return i;
}

/** 加入三角形，繞向自動校正使幾何法線與 `want` 同向。 */
function pushTri(acc: Acc, i0: number, i1: number, i2: number, want: V3): void {
  const p = (i: number): V3 => [acc.pos[i * 3]!, acc.pos[i * 3 + 1]!, acc.pos[i * 3 + 2]!];
  const a = p(i0);
  const b = p(i1);
  const c = p(i2);
  const n = cross(sub(b, a), sub(c, a));
  if (len(n) < 1e-12) return; // 退化三角形直接丟棄（並由驗證另行回報來源）
  if (dot(n, want) >= 0) acc.idx.push(i0, i1, i2);
  else acc.idx.push(i0, i2, i1);
}

export interface Frame {
  origin: V3;
  u: V3;
  v: V3;
  /** 外向法線（需與 u×v 同向或反向皆可，繞向自動校正）。 */
  normal: V3;
  /** 板厚方向（預設 -normal）。前傾斜面板用 (0,0,-1)，使內面為純平移、不與相鄰面板內面重疊。 */
  depthDir?: V3;
}

export const framePoint = (f: Frame, a: number, b: number, depth = 0): V3 => {
  const d = f.depthDir ?? [-f.normal[0], -f.normal[1], -f.normal[2]];
  return [
    f.origin[0] + a * f.u[0] + b * f.v[0] + depth * d[0],
    f.origin[1] + a * f.u[1] + b * f.v[1] + depth * d[1],
    f.origin[2] + a * f.u[2] + b * f.v[2] + depth * d[2],
  ];
};

type UvFn = (p: V3, n: V3) => V2;

export interface PanelOpts {
  frame: Frame;
  /** 外輪廓（CCW，於 frame 的 a,b 座標）。 */
  outline: V2[];
  /** 貫穿開口（CCW）。 */
  holes?: V2[][];
  /** 凹槽（不穿透）：多邊形 CCW ＋深度。 */
  pockets?: { poly: V2[]; depth: number }[];
  thickness: number;
  /** 輪廓邊緣（側面）是否生成；預設 true。可傳 (i)=>boolean 針對每條邊。 */
  rim?: boolean | ((edgeIndex: number) => boolean);
  uvOuter: UvFn;
  uvInner?: UvFn;
  uvReveal?: UvFn;
  uvPocket?: UvFn;
  /** 轉折超過此角度（弧度）的頂點不平滑。 */
  crease?: number;
  /** 不生成外表面蓋（用於只要側面）。 */
  noOuter?: boolean;
  /** 內表面使用不同輪廓（例如被天花板截斷）。 */
  innerOutline?: V2[];
  /** 貫穿開口是否生成側壁（LOD2 可關閉）。預設 true。 */
  walls?: boolean;
}

export interface PanelResult {
  /** 外表面＋貫穿開口側壁＋凹槽＋輪廓側面。 */
  shell: Acc;
  /** 內表面蓋（貫穿開口與外表面對齊）。 */
  inner: Acc;
}

function triangulate(outline: V2[], holes: V2[][]): { pts: V2[]; tris: number[][] } {
  const c = outline.map((p) => new THREE.Vector2(p[0], p[1]));
  const h = holes.map((hole) => hole.map((p) => new THREE.Vector2(p[0], p[1])));
  const tris = THREE.ShapeUtils.triangulateShape(c, h);
  const pts: V2[] = [...outline];
  for (const hole of holes) pts.push(...hole);
  return { pts, tris };
}

/** 多邊形側壁：kind 'outline'（空氣在右側）或 'hole'（空氣在左側）。 */
function addWall(
  acc: Acc,
  f: Frame,
  poly: V2[],
  kind: 'outline' | 'hole',
  d0: number,
  d1: number,
  uv: UvFn,
  crease: number,
  edgeFilter?: (i: number) => boolean,
): void {
  const n = poly.length;
  const edgeN: V3[] = [];
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy) || 1;
    const n2: V2 = kind === 'outline' ? [dy / l, -dx / l] : [-dy / l, dx / l];
    edgeN.push(norm(add(mul(f.u, n2[0]), mul(f.v, n2[1]))));
  }
  const cosC = Math.cos(crease);
  const vertN = (i: number, edge: number): V3 => {
    // 頂點 i 在邊 edge 上使用的法線（平滑或折角）
    const prev = edgeN[(i - 1 + n) % n]!;
    const next = edgeN[i]!;
    if (dot(prev, next) > cosC) return norm(add(prev, next));
    return edgeN[edge]!;
  };
  for (let i = 0; i < n; i++) {
    if (edgeFilter && !edgeFilter(i)) continue;
    const j = (i + 1) % n;
    const a = poly[i]!;
    const b = poly[j]!;
    const pa0 = framePoint(f, a[0], a[1], d0);
    const pb0 = framePoint(f, b[0], b[1], d0);
    const pa1 = framePoint(f, a[0], a[1], d1);
    const pb1 = framePoint(f, b[0], b[1], d1);
    const na = vertN(i, i);
    const nb = vertN(j, i);
    const e = edgeN[i]!;
    const v0 = pushVert(acc, pa0, na, uv(pa0, na));
    const v1 = pushVert(acc, pb0, nb, uv(pb0, nb));
    const v2 = pushVert(acc, pb1, nb, uv(pb1, nb));
    const v3 = pushVert(acc, pa1, na, uv(pa1, na));
    pushTri(acc, v0, v1, v2, e);
    pushTri(acc, v0, v2, v3, e);
  }
}

function addCap(acc: Acc, f: Frame, pts: V2[], tris: number[][], depth: number, facing: 1 | -1, uv: UvFn): void {
  const nrm: V3 = facing === 1 ? f.normal : [-f.normal[0], -f.normal[1], -f.normal[2]];
  const base: number[] = pts.map((p) => {
    const P = framePoint(f, p[0], p[1], depth);
    return pushVert(acc, P, nrm, uv(P, nrm));
  });
  for (const t of tris) pushTri(acc, base[t[0]!]!, base[t[1]!]!, base[t[2]!]!, nrm);
}

export function buildPanel(o: PanelOpts): PanelResult {
  const f = o.frame;
  const crease = o.crease ?? 0.9;
  const shell = newAcc();
  const inner = newAcc();
  const holes = o.holes ?? [];
  const pockets = o.pockets ?? [];
  const uvInner = o.uvInner ?? o.uvOuter;
  const uvReveal = o.uvReveal ?? o.uvOuter;
  const uvPocket = o.uvPocket ?? o.uvReveal ?? o.uvOuter;

  if (!o.noOuter) {
    const outerT = triangulate(o.outline, [...holes, ...pockets.map((p) => p.poly)]);
    addCap(shell, f, outerT.pts, outerT.tris, 0, 1, o.uvOuter);
  }
  const innerT = triangulate(o.innerOutline ?? o.outline, holes);
  addCap(inner, f, innerT.pts, innerT.tris, o.thickness, -1, uvInner);

  const rimOn = o.rim ?? true;
  if (rimOn) {
    const filt = typeof rimOn === 'function' ? rimOn : undefined;
    addWall(shell, f, o.outline, 'outline', 0, o.thickness, uvReveal, crease, filt);
  }
  if (o.walls !== false) for (const h of holes) addWall(shell, f, h, 'hole', 0, o.thickness, uvReveal, crease);
  for (const p of pockets) {
    addWall(shell, f, p.poly, 'hole', 0, p.depth, uvPocket, crease);
    const pt = triangulate(p.poly, []);
    addCap(shell, f, pt.pts, pt.tris, p.depth, 1, uvPocket);
  }
  return { shell, inner };
}

/** 單純的單面多邊形（例如凹槽底、平板），法線朝 facing。 */
export function buildFlatPoly(f: Frame, outline: V2[], holes: V2[][], depth: number, facing: 1 | -1, uv: UvFn): Acc {
  const acc = newAcc();
  const t = triangulate(outline, holes);
  addCap(acc, f, t.pts, t.tris, depth, facing, uv);
  return acc;
}

/** 側壁帶（任意多邊形邊緣掃過 d0→d1）。 */
export function buildWall(
  f: Frame,
  poly: V2[],
  kind: 'outline' | 'hole',
  d0: number,
  d1: number,
  uv: UvFn,
  crease = 0.9,
): Acc {
  const acc = newAcc();
  addWall(acc, f, poly, kind, d0, d1, uv, crease);
  return acc;
}

export interface GridOpts {
  nu: number;
  nv: number;
  pos: (i: number, j: number) => V3;
  nrm: (i: number, j: number) => V3;
  uv: (i: number, j: number, p: V3) => V2;
}

/** 格網曲面。繞向依頂點法線自動校正。 */
export function buildGrid(o: GridOpts): Acc {
  const acc = newAcc();
  const idx: number[][] = [];
  for (let j = 0; j <= o.nv; j++) {
    const row: number[] = [];
    for (let i = 0; i <= o.nu; i++) {
      const p = o.pos(i, j);
      const n = o.nrm(i, j);
      row.push(pushVert(acc, p, n, o.uv(i, j, p)));
    }
    idx.push(row);
  }
  for (let j = 0; j < o.nv; j++) {
    for (let i = 0; i < o.nu; i++) {
      const a = idx[j]![i]!;
      const b = idx[j]![i + 1]!;
      const c = idx[j + 1]![i + 1]!;
      const d = idx[j + 1]![i]!;
      const want = norm(add(add([acc.nrm[a * 3]!, acc.nrm[a * 3 + 1]!, acc.nrm[a * 3 + 2]!], [acc.nrm[c * 3]!, acc.nrm[c * 3 + 1]!, acc.nrm[c * 3 + 2]!]), [0, 0, 0]));
      pushTri(acc, a, b, c, want);
      pushTri(acc, a, c, d, want);
    }
  }
  return acc;
}

/** 圓角矩形多邊形（CCW）。每個圓角 segs 段（點數 4*(segs+1)）。 */
export function roundedRect(cx: number, cy: number, w: number, h: number, r: number, segs: number): V2[] {
  const hw = w / 2;
  const hh = h / 2;
  const rr = Math.min(r, hw, hh);
  if (rr <= 1e-9 || segs < 1) {
    return [
      [cx - hw, cy - hh],
      [cx + hw, cy - hh],
      [cx + hw, cy + hh],
      [cx - hw, cy + hh],
    ];
  }
  const pts: V2[] = [];
  const corners: [number, number, number][] = [
    [cx + hw - rr, cy - hh + rr, -Math.PI / 2],
    [cx + hw - rr, cy + hh - rr, 0],
    [cx - hw + rr, cy + hh - rr, Math.PI / 2],
    [cx - hw + rr, cy - hh + rr, Math.PI],
  ];
  for (const [ox, oy, a0] of corners) {
    for (let s = 0; s <= segs; s++) {
      const a = a0 + (Math.PI / 2) * (s / segs);
      pts.push([ox + rr * Math.cos(a), oy + rr * Math.sin(a)]);
    }
  }
  return pts;
}

/** 圓弧點（含端點）。 */
export function arcPts(cx: number, cy: number, r: number, a0: number, a1: number, segs: number): V2[] {
  const out: V2[] = [];
  for (let s = 0; s <= segs; s++) {
    const a = a0 + (a1 - a0) * (s / segs);
    out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return out;
}

export function polyArea(p: V2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

/** 確保多邊形為 CCW。 */
export function ccw(p: V2[]): V2[] {
  return polyArea(p) >= 0 ? p : [...p].reverse();
}

/** 對凸多邊形（CCW）的每個角倒圓角。 */
export function roundPoly(pts: V2[], r: number, segs: number): V2[] {
  if (segs < 1 || r <= 1e-9) return pts.map((p) => [...p] as V2);
  const out: V2[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const P = pts[i]!;
    const A = pts[(i - 1 + n) % n]!;
    const B = pts[(i + 1) % n]!;
    const e1: V2 = [A[0] - P[0], A[1] - P[1]];
    const e2: V2 = [B[0] - P[0], B[1] - P[1]];
    const l1 = Math.hypot(e1[0], e1[1]);
    const l2 = Math.hypot(e2[0], e2[1]);
    e1[0] /= l1; e1[1] /= l1; e2[0] /= l2; e2[1] /= l2;
    const ang = Math.acos(Math.max(-1, Math.min(1, e1[0] * e2[0] + e1[1] * e2[1])));
    let d = r / Math.tan(ang / 2);
    d = Math.min(d, 0.5 * l1, 0.5 * l2);
    const rr = d * Math.tan(ang / 2);
    const T1: V2 = [P[0] + e1[0] * d, P[1] + e1[1] * d];
    const T2: V2 = [P[0] + e2[0] * d, P[1] + e2[1] * d];
    const bis: V2 = [e1[0] + e2[0], e1[1] + e2[1]];
    const bl = Math.hypot(bis[0], bis[1]);
    const cdist = rr / Math.sin(ang / 2);
    const c: V2 = [P[0] + (bis[0] / bl) * cdist, P[1] + (bis[1] / bl) * cdist];
    const a1 = Math.atan2(T1[1] - c[1], T1[0] - c[0]);
    let a2 = Math.atan2(T2[1] - c[1], T2[0] - c[0]);
    let da = a2 - a1;
    while (da > Math.PI) da -= 2 * Math.PI;
    while (da < -Math.PI) da += 2 * Math.PI;
    a2 = a1 + da;
    for (let s = 0; s <= segs; s++) {
      const a = a1 + (a2 - a1) * (s / segs);
      out.push([c[0] + rr * Math.cos(a), c[1] + rr * Math.sin(a)]);
    }
  }
  return out;
}

/** 將凸多邊形（CCW）向外偏移 d。 */
export function offsetPoly(pts: V2[], d: number): V2[] {
  const n = pts.length;
  const lines: { p: V2; dir: V2 }[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const l = Math.hypot(dx, dy);
    const nx = dy / l;
    const ny = -dx / l;
    lines.push({ p: [a[0] + nx * d, a[1] + ny * d], dir: [dx / l, dy / l] });
  }
  const out: V2[] = [];
  for (let i = 0; i < n; i++) {
    const l1 = lines[(i - 1 + n) % n]!;
    const l2 = lines[i]!;
    const det = l1.dir[0] * l2.dir[1] - l1.dir[1] * l2.dir[0];
    const t = ((l2.p[0] - l1.p[0]) * l2.dir[1] - (l2.p[1] - l1.p[1]) * l2.dir[0]) / det;
    out.push([l1.p[0] + l1.dir[0] * t, l1.p[1] + l1.dir[1] * t]);
  }
  return out;
}
