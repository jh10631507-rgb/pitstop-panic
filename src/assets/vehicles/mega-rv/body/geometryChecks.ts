/**
 * 幾何品質檢查：退化三角、法線一致性、重複面、共面重疊（Z-fighting）、裂縫、自相交、UV。
 * 在世界座標三角形上運算（Body 無變換）。結果為數量與樣本，供測試與報告使用。
 */
import * as THREE from 'three';

type V = [number, number, number];

export interface Tri {
  part: string;
  a: V; b: V; c: V;
  ia: number; ib: number; ic: number; // 焊接後頂點 ID
  n: V; // 幾何法線（單位）
  area: number;
  vn: V; // 頂點法線平均
}

export interface GeometryReport {
  triangles: number;
  degenerate: number;
  flippedNormals: { count: number; samples: string[] };
  duplicateFaces: { count: number; samples: string[] };
  coplanarOverlaps: { count: number; samples: string[] };
  cracks: { count: number; samples: string[] };
  selfIntersections: { count: number; samples: string[] };
  nonManifoldEdges: number;
  uvOutOfRange: number;
  nanValues: number;
  doubleSidedMaterials: number;
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);

export function collectTriangles(root: THREE.Object3D, only?: (m: THREE.Mesh) => boolean): { tris: Tri[]; nan: number; uvBad: number; doubleSided: number } {
  const weld = new Map<string, number>();
  const idOf = (p: V): number => {
    const k = `${Math.round(p[0] * 1e5)},${Math.round(p[1] * 1e5)},${Math.round(p[2] * 1e5)}`;
    let v = weld.get(k);
    if (v === undefined) { v = weld.size; weld.set(k, v); }
    return v;
  };
  const tris: Tri[] = [];
  let nan = 0;
  let uvBad = 0;
  let doubleSided = 0;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (only && !only(m))) return;
    const mat = m.material as THREE.Material;
    if (mat.side === THREE.DoubleSide) doubleSided++;
    const g = m.geometry;
    const pos = g.attributes.position!;
    const nrm = g.attributes.normal!;
    const uv = g.attributes.uv;
    const idx = g.index!;
    const mw = m.matrixWorld;
    const P: V[] = [];
    const N: V[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mw);
      P.push([v.x, v.y, v.z]);
      v.fromBufferAttribute(nrm, i).transformDirection(mw);
      N.push([v.x, v.y, v.z]);
      if (!Number.isFinite(P[i]![0] + P[i]![1] + P[i]![2])) nan++;
      if (uv) {
        const u = uv.getX(i);
        const w = uv.getY(i);
        if (!Number.isFinite(u + w)) nan++;
        else if (u < -1e-4 || u > 1 + 1e-4 || w < -1e-4 || w > 1 + 1e-4) uvBad++;
      }
    }
    for (let t = 0; t < idx.count; t += 3) {
      const i0 = idx.getX(t);
      const i1 = idx.getX(t + 1);
      const i2 = idx.getX(t + 2);
      const a = P[i0]!, b = P[i1]!, c = P[i2]!;
      const cr = cross(sub(b, a), sub(c, a));
      const area = len(cr) / 2;
      const n: V = area > 0 ? [cr[0] / (2 * area), cr[1] / (2 * area), cr[2] / (2 * area)] : [0, 0, 0];
      const vn: V = [N[i0]![0] + N[i1]![0] + N[i2]![0], N[i0]![1] + N[i1]![1] + N[i2]![1], N[i0]![2] + N[i1]![2] + N[i2]![2]];
      tris.push({ part: m.name, a, b, c, ia: idOf(a), ib: idOf(b), ic: idOf(c), n, area, vn });
    }
  });
  return { tris, nan, uvBad, doubleSided };
}

const cell = 0.5;
function triBounds(t: Tri): { min: V; max: V } {
  return {
    min: [Math.min(t.a[0], t.b[0], t.c[0]), Math.min(t.a[1], t.b[1], t.c[1]), Math.min(t.a[2], t.b[2], t.c[2])],
    max: [Math.max(t.a[0], t.b[0], t.c[0]), Math.max(t.a[1], t.b[1], t.c[1]), Math.max(t.a[2], t.b[2], t.c[2])],
  };
}
function buildGrid(tris: Tri[], pad = 1e-4): Map<string, number[]> {
  const grid = new Map<string, number[]>();
  tris.forEach((t, i) => {
    const b = triBounds(t);
    for (let x = Math.floor((b.min[0] - pad) / cell); x <= Math.floor((b.max[0] + pad) / cell); x++)
      for (let y = Math.floor((b.min[1] - pad) / cell); y <= Math.floor((b.max[1] + pad) / cell); y++)
        for (let z = Math.floor((b.min[2] - pad) / cell); z <= Math.floor((b.max[2] + pad) / cell); z++) {
          const k = `${x},${y},${z}`;
          const l = grid.get(k);
          if (l) l.push(i); else grid.set(k, [i]);
        }
  });
  return grid;
}
function candidatePairs(tris: Tri[], grid: Map<string, number[]>): Set<number> {
  const out = new Set<number>();
  const N = tris.length;
  for (const l of grid.values()) {
    for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
      const a = Math.min(l[i]!, l[j]!);
      const b = Math.max(l[i]!, l[j]!);
      out.add(a * N + b);
    }
  }
  return out;
}

function pointTriDist(p: V, t: Tri): number {
  // 點到三角形距離（Ericson）
  const a = t.a, b = t.b, c = t.c;
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return len(ap);
  const bp = sub(p, b);
  const d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return len(bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return len(sub(p, [a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v])); }
  const cp = sub(p, c);
  const d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return len(cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return len(sub(p, [a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w])); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return len(sub(p, [b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w])); }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom, w = vc * denom;
  return len(sub(p, [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]));
}

/** 線段穿刺三角形（嚴格內部）。 */
function segPierceTri(p: V, q: V, t: Tri, eps = 1e-4): boolean {
  const e1 = sub(t.b, t.a), e2 = sub(t.c, t.a);
  const d = sub(q, p);
  const h = cross(d, e2);
  const det = dot(e1, h);
  const cn = cross(e1, e2);
  if (Math.abs(det) < 1e-12 || Math.abs(det) < 1e-4 * len(cn) * len(d)) return false; // 近共面：交由共面檢查
  const f = 1 / det;
  const s = sub(p, t.a);
  const u = f * dot(s, h);
  if (u < eps || u > 1 - eps) return false;
  const qv = cross(s, e1);
  const v = f * dot(d, qv);
  if (v < eps || u + v > 1 - eps) return false;
  const tt = f * dot(e2, qv);
  const L = len(d);
  return tt * L > 2e-4 && (1 - tt) * L > 2e-4; // float32 頂點雜訊以 0.2 mm 絕對容差吸收
}

function inTri2D(p: [number, number], a: [number, number], b: [number, number], c: [number, number], m: number): boolean {
  const s = (p1: [number, number], p2: [number, number], p3: [number, number]): number => (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1]);
  const d1 = s(p, a, b), d2 = s(p, b, c), d3 = s(p, c, a);
  return (d1 > m && d2 > m && d3 > m) || (d1 < -m && d2 < -m && d3 < -m);
}

export function runGeometryChecks(root: THREE.Object3D, only?: (m: THREE.Mesh) => boolean): GeometryReport {
  const { tris, nan, uvBad, doubleSided } = collectTriangles(root, only);
  const rep: GeometryReport = {
    triangles: tris.length, degenerate: 0, flippedNormals: { count: 0, samples: [] }, duplicateFaces: { count: 0, samples: [] },
    coplanarOverlaps: { count: 0, samples: [] }, cracks: { count: 0, samples: [] }, selfIntersections: { count: 0, samples: [] },
    nonManifoldEdges: 0, uvOutOfRange: uvBad, nanValues: nan, doubleSidedMaterials: doubleSided,
  };
  const note = (r: { count: number; samples: string[] }, s: string): void => { r.count++; if (r.samples.length < 8) r.samples.push(s); };
  const fmt = (t: Tri): string => `${t.part}[(${t.a.map((x) => x.toFixed(2))}) (${t.b.map((x) => x.toFixed(2))}) (${t.c.map((x) => x.toFixed(2))})]`;

  // 退化 / 法線方向
  for (const t of tris) {
    if (t.area < 1e-10) { rep.degenerate++; continue; }
    const l = len(t.vn);
    if (l > 1e-9 && dot(t.n, t.vn) / l < 0.15) note(rep.flippedNormals, fmt(t));
  }

  // 重複面（同三個焊接頂點）
  const seen = new Map<string, Tri>();
  for (const t of tris) {
    const k = [t.ia, t.ib, t.ic].sort((x, y) => x - y).join('_');
    if (seen.has(k)) note(rep.duplicateFaces, `${t.part} ≈ ${seen.get(k)!.part} ${fmt(t)}`);
    else seen.set(k, t);
  }

  // 邊表：邊界邊與非流形邊
  const edges = new Map<string, { n: number; tri: number; a: V; b: V }>();
  tris.forEach((t, i) => {
    const e = [[t.ia, t.ib, t.a, t.b], [t.ib, t.ic, t.b, t.c], [t.ic, t.ia, t.c, t.a]] as [number, number, V, V][];
    for (const [u, v, pa, pb] of e) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      const r = edges.get(k);
      if (r) r.n++; else edges.set(k, { n: 1, tri: i, a: pa, b: pb });
    }
  });
  for (const r of edges.values()) if (r.n > 2) rep.nonManifoldEdges++;
  const grid = buildGrid(tris, 2e-4);
  const triOfCell = (p: V): number[] => grid.get(`${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)},${Math.floor(p[2] / cell)}`) ?? [];
  const vertSets = tris.map((t) => new Set([t.ia, t.ib, t.ic]));
  for (const r of edges.values()) {
    if (r.n !== 1) continue;
    const mid: V = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, (r.a[2] + r.b[2]) / 2];
    let ok = false;
    for (const j of triOfCell(mid)) {
      if (j === r.tri) continue;
      if (pointTriDist(mid, tris[j]!) < 2e-4 && pointTriDist(r.a, tris[j]!) < 2e-4 && pointTriDist(r.b, tris[j]!) < 2e-4) { ok = true; break; }
    }
    if (!ok) {
      // 長邊被其他網格以多段邊覆蓋（T 接縫）：中點在別的三角形的邊上即可
      for (const j of triOfCell(mid)) {
        if (j === r.tri) continue;
        if (pointTriDist(mid, tris[j]!) < 2e-4) { ok = true; break; }
      }
    }
    if (!ok) note(rep.cracks, `${tris[r.tri]!.part} edge (${r.a.map((x) => x.toFixed(3))})→(${r.b.map((x) => x.toFixed(3))})`);
  }

  // 共面重疊與自相交
  const pairs = candidatePairs(tris, grid);
  const N = tris.length;
  const bounds = tris.map(triBounds);
  for (const key of pairs) {
    const i = Math.floor(key / N);
    const j = key % N;
    const A = tris[i]!, B = tris[j]!;
    if (A.area < 1e-10 || B.area < 1e-10) continue;
    const bi = bounds[i]!, bj = bounds[j]!;
    if (bi.min[0] > bj.max[0] + 1e-6 || bj.min[0] > bi.max[0] + 1e-6 || bi.min[1] > bj.max[1] + 1e-6 || bj.min[1] > bi.max[1] + 1e-6 || bi.min[2] > bj.max[2] + 1e-6 || bj.min[2] > bi.max[2] + 1e-6) continue;
    const parallel = Math.abs(dot(A.n, B.n)) > 0.99999;
    if (parallel) {
      const dist = Math.abs(dot(A.n, sub(B.a, A.a)));
      if (dist < 1e-4) {
        // 共面：投影到 A 平面做 2D 重疊測試
        const ax = Math.abs(A.n[0]) > 0.9 ? 0 : Math.abs(A.n[1]) > 0.9 ? 1 : 2;
        const pr = (p: V): [number, number] => (ax === 0 ? [p[1], p[2]] : ax === 1 ? [p[0], p[2]] : [p[0], p[1]]);
        const a = [pr(A.a), pr(A.b), pr(A.c)] as [[number, number], [number, number], [number, number]];
        const b = [pr(B.a), pr(B.b), pr(B.c)] as [[number, number], [number, number], [number, number]];
        const samples = (t: typeof a): [number, number][] => {
          const cx = (t[0][0] + t[1][0] + t[2][0]) / 3, cy = (t[0][1] + t[1][1] + t[2][1]) / 3;
          const out: [number, number][] = [[cx, cy]];
          for (const v of t) out.push([cx + (v[0] - cx) * 0.7, cy + (v[1] - cy) * 0.7]);
          return out;
        };
        let overlap = false;
        for (const s of samples(a)) if (inTri2D(s, b[0], b[1], b[2], 1e-9)) { overlap = true; break; }
        if (!overlap) for (const s of samples(b)) if (inTri2D(s, a[0], a[1], a[2], 1e-9)) { overlap = true; break; }
        if (overlap) note(rep.coplanarOverlaps, `${A.part} × ${B.part} ${fmt(A)}`);
        continue;
      }
    }
    // 共用頂點者略過（相鄰面）
    let shared = false;
    for (const v of vertSets[i]!) if (vertSets[j]!.has(v)) { shared = true; break; }
    if (shared) continue;
    const hit =
      segPierceTri(A.a, A.b, B) || segPierceTri(A.b, A.c, B) || segPierceTri(A.c, A.a, B) ||
      segPierceTri(B.a, B.b, A) || segPierceTri(B.b, B.c, A) || segPierceTri(B.c, B.a, A);
    if (hit) note(rep.selfIntersections, `${A.part} × ${B.part} ${fmt(A)} ✕ ${fmt(B)}`);
  }
  return rep;
}

export interface NonManifoldGroup {
  key: string; // 分類鍵：涉及的零件組合
  count: number;
  /** 共享該邊的三角形其法線方向分類：同向 ≥2 即疊面，否則為正常 T/L 接縫 */
  sameSide: number;
  samples: string[];
}

/** 逐一列出 >2 面共邊，依涉及零件分組，並判斷是否為「同側重疊」（真問題）或「兩片殼體在邊線相遇」（結構性接縫）。 */
export function nonManifoldReport(root: THREE.Object3D): { total: number; maxFacesPerEdge: number; groups: NonManifoldGroup[]; unexpected: string[] } {
  const { tris } = collectTriangles(root);
  const edges = new Map<string, { tri: number[]; a: V; b: V }>();
  tris.forEach((t, i) => {
    const e = [[t.ia, t.ib, t.a, t.b], [t.ib, t.ic, t.b, t.c], [t.ic, t.ia, t.c, t.a]] as [number, number, V, V][];
    for (const [u, v, pa, pb] of e) {
      const k = u < v ? `${u}_${v}` : `${v}_${u}`;
      const r = edges.get(k);
      if (r) r.tri.push(i); else edges.set(k, { tri: [i], a: pa, b: pb });
    }
  });
  const groups = new Map<string, NonManifoldGroup>();
  const unexpected: string[] = [];
  let total = 0;
  let maxFaces = 0;
  for (const r of edges.values()) {
    if (r.tri.length <= 2) continue;
    total++;
    maxFaces = Math.max(maxFaces, r.tri.length);
    const parts = [...new Set(r.tri.map((i) => tris[i]!.part))].sort();
    const key = parts.join(' + ');
    // 沿邊的方向向量；將各三角形的「離邊方向」投影到垂直邊的平面，找出任意兩片之間夾角為 0（疊面）
    const ed = sub(r.b, r.a);
    const el = len(ed) || 1;
    const e: V = [ed[0] / el, ed[1] / el, ed[2] / el];
    const dirs = r.tri.map((i) => {
      const t = tris[i]!;
      const pts = [t.a, t.b, t.c];
      const mid: V = [(r.a[0] + r.b[0]) / 2, (r.a[1] + r.b[1]) / 2, (r.a[2] + r.b[2]) / 2];
      // 第三頂點
      let o = pts[0]!;
      let best = -1;
      for (const p of pts) { const d = len(cross(sub(p, r.a), e)); if (d > best) { best = d; o = p; } }
      const w = sub(o, mid);
      const wp: V = [w[0] - dot(w, e) * e[0], w[1] - dot(w, e) * e[1], w[2] - dot(w, e) * e[2]];
      const l = len(wp) || 1;
      return [wp[0] / l, wp[1] / l, wp[2] / l] as V;
    });
    let overlap = 0;
    for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) if (dot(dirs[i]!, dirs[j]!) > 0.9999) overlap++;
    let g = groups.get(key);
    if (!g) { g = { key, count: 0, sameSide: 0, samples: [] }; groups.set(key, g); }
    g.count++;
    if (overlap) { g.sameSide++; if (unexpected.length < 20) unexpected.push(`${key}: (${r.a.map((x) => x.toFixed(3))})→(${r.b.map((x) => x.toFixed(3))}) faces=${r.tri.length}`); }
    if (g.samples.length < 3) g.samples.push(`(${r.a.map((x) => x.toFixed(3))})→(${r.b.map((x) => x.toFixed(3))}) faces=${r.tri.length}`);
  }
  return { total, maxFacesPerEdge: maxFaces, groups: [...groups.values()].sort((x, y) => y.count - x.count), unexpected };
}

/* ------------------------------------------------------------------ UV 統計（D-R02-001） */
export interface UvZoneStat { zone: string; tris: number; area: number; median: number; badShare: number }
export interface UvPartStat {
  part: string;
  tris: number;
  area: number;
  /** 依貼圖區（paint / 各 tile）分區：區內貼圖密度（UV 面積 / 世界面積）偏離區中位數 ±15% 者的面積占比。 */
  zones: UvZoneStat[];
  /** 零 UV 面積三角形（純色區）數量與世界面積。 */
  zeroUv: { tris: number; area: number };
  /** 方格形變（奇異值比 −1）>15% 的面積占比（資訊；paint 區 u/v 密度為設計上不等向）。 */
  anisoShare: number;
}
export function uvStats(root: THREE.Object3D, tiles: Record<string, [number, number, number, number]>): UvPartStat[] {
  const out: UvPartStat[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const g = m.geometry as THREE.BufferGeometry;
    const p = g.attributes.position!;
    const uv = g.attributes.uv!;
    const ix = g.index!;
    const zoneOf = (u: number, v: number): string => {
      for (const [k, r] of Object.entries(tiles)) if (u >= r[0] && u <= r[2] && v >= r[1] && v <= r[3]) return k;
      return 'paint';
    };
    const per = new Map<string, { d: number; w: number }[]>();
    let zt = 0, za = 0, tris = 0, area = 0, anisoW = 0, anisoTot = 0;
    for (let t = 0; t < ix.count; t += 3) {
      const i = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)];
      const P = i.map((k) => new THREE.Vector3(p.getX(k), p.getY(k), p.getZ(k)));
      const U = i.map((k) => new THREE.Vector2(uv.getX(k), uv.getY(k)));
      const e1 = new THREE.Vector3().subVectors(P[1]!, P[0]!);
      const e2 = new THREE.Vector3().subVectors(P[2]!, P[0]!);
      const wa = new THREE.Vector3().crossVectors(e1, e2).length() / 2;
      if (wa < 1e-9) continue;
      tris++; area += wa;
      const du1 = U[1]!.clone().sub(U[0]!), du2 = U[2]!.clone().sub(U[0]!);
      const det = du1.x * du2.y - du2.x * du1.y;
      const ua = Math.abs(det) / 2;
      if (ua < 1e-12) { zt++; za += wa; continue; }
      const z = zoneOf((U[0]!.x + U[1]!.x + U[2]!.x) / 3, (U[0]!.y + U[1]!.y + U[2]!.y) / 3);
      (per.get(z) ?? per.set(z, []).get(z)!).push({ d: ua / wa, w: wa });
      const Su = e1.clone().multiplyScalar(du2.y).addScaledVector(e2, -du1.y).multiplyScalar(1 / det);
      const Sv = e1.clone().multiplyScalar(-du2.x).addScaledVector(e2, du1.x).multiplyScalar(1 / det);
      const a_ = Su.dot(Su), b_ = Su.dot(Sv), c_ = Sv.dot(Sv);
      const tr = a_ + c_, dt = a_ * c_ - b_ * b_;
      const disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - dt));
      const aniso = Math.sqrt((tr / 2 + disc) / Math.max(1e-30, tr / 2 - disc)) - 1;
      anisoTot += wa;
      if (aniso > 0.15) anisoW += wa;
    }
    const zones: UvZoneStat[] = [];
    for (const [zone, rows] of per) {
      const s = [...rows].sort((x, y) => x.d - y.d);
      const tot = s.reduce((q, r) => q + r.w, 0);
      let acc = 0, med = s[0]!.d;
      for (const r of s) { acc += r.w; if (acc >= tot / 2) { med = r.d; break; } }
      const bad = s.filter((r) => Math.abs(r.d / med - 1) > 0.15).reduce((q, r) => q + r.w, 0) / tot;
      zones.push({ zone, tris: s.length, area: tot, median: med, badShare: bad });
    }
    out.push({ part: m.name, tris, area, zones, zeroUv: { tris: zt, area: za }, anisoShare: anisoTot > 0 ? anisoW / anisoTot : 0 });
  });
  return out;
}
