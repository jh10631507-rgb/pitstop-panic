import * as THREE from 'three';
import { OpeningSpec, bow, paneSdf, windowSdf } from './spec.ts';
import { DIVIDER_END_GAP } from './geometry.ts';

type RootLike = THREE.Object3D;
function st(root: RootLike): any { return root.userData.windshield; }
function levelMeshes(root: RootLike, lod: 'LOD0' | 'LOD1' | 'LOD2'): THREE.Mesh[] { return st(root).meshes[lod]; }
/** Positions in the plane frame (geometry is authored there; root tilt not applied). */
function verts(g: THREE.BufferGeometry): Float32Array { return g.attributes.position.array as Float32Array; }

/** Boundary (free) edge vertices of an open sheet, merged by position. */
function freeEdgeVertices(g: THREE.BufferGeometry): [number, number, number][] {
  const p = verts(g), idx = g.index!.array, key = (i: number) => `${Math.round(p[i * 3] * 1e6)},${Math.round(p[i * 3 + 1] * 1e6)},${Math.round(p[i * 3 + 2] * 1e6)}`;
  const edges = new Map<string, { n: number; a: number; b: number }>();
  for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) {
    const a = idx[t + e], b = idx[t + (e + 1) % 3], ka = key(a), kb = key(b), k = ka < kb ? ka + '|' + kb : kb + '|' + ka;
    const r = edges.get(k); if (r) r.n++; else edges.set(k, { n: 1, a, b });
  }
  const out = new Map<string, [number, number, number]>();
  for (const e of edges.values()) if (e.n === 1) for (const i of [e.a, e.b]) out.set(key(i), [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]]);
  return [...out.values()];
}
/** Vertices belonging to the edge wall of a glass volume = vertices of triangles whose normal lies (nearly) in the plane. */
function wallVertices(g: THREE.BufferGeometry): [number, number, number][] {
  const p = verts(g), idx = g.index!.array, set = new Map<string, [number, number, number]>();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let t = 0; t < idx.length; t += 3) {
    a.fromArray(p, idx[t] * 3); b.fromArray(p, idx[t + 1] * 3); c.fromArray(p, idx[t + 2] * 3);
    n.subVectors(b, a).cross(c.clone().sub(a)).normalize();
    if (Math.abs(n.z) < 0.5) for (const v of [a, b, c]) set.set(`${v.x},${v.y},${v.z}`, [v.x, v.y, v.z]);
  }
  return [...set.values()];
}

export interface FitReport { pass: boolean; toleranceMm: number; maxErrorMm: number; parts: Record<string, { maxMm: number; samples: number; detail?: string }>; provisional: true; note: string }
/** Measures REAL generated vertices (boundary vertices of each mesh) against the OpeningSpec analytic outline. */
export function validateWindshieldFit(root: RootLike, tolMm = 2): FitReport {
  const s = st(root), spec: OpeningSpec = s.spec, parts: FitReport['parts'] = {};
  const rec = (name: string, e: number, detail?: string) => { const p = (parts[name] ??= { maxMm: 0, samples: 0 }); p.maxMm = Math.max(p.maxMm, e * 1000); p.samples++; if (detail) p.detail = detail; };
  for (const m of levelMeshes(root, 'LOD0')) {
    const g = m.geometry, n = m.name;
    if (n.startsWith('WindshieldGlass')) {
      const side = n.endsWith('_L') ? 1 : -1, t2 = spec.glassThickness / 2;
      for (const [x, y, z] of wallVertices(g)) {
        rec(n, Math.abs(paneSdf(spec, side as 1 | -1, x, y)));
        rec(n + '#z', Math.abs(Math.abs(z - bow(spec, x, y)) - t2));
      }
    } else if (n.startsWith('WindshieldRubberSeal')) {
      const side = n.endsWith('_L') ? 1 : -1;
      for (const [x, y] of freeEdgeVertices(g)) { const d = paneSdf(spec, side as 1 | -1, x, y); rec(n, Math.min(Math.abs(d), Math.abs(d + spec.sealWidth))); }
    } else if (n === 'WindshieldOuterFrame') {
      for (const [x, y] of freeEdgeVertices(g)) { const d = windowSdf(spec, x, y); rec(n, Math.min(Math.abs(d), Math.abs(d + spec.frameLip))); }
    } else if (n === 'WindshieldInnerFrame') {
      for (const [x, y] of freeEdgeVertices(g)) { const d = windowSdf(spec, x, y); rec(n, Math.min(Math.abs(d), Math.abs(d + 0.026))); }
    } else if (n === 'WindshieldCenterDivider') {
      const bb = new THREE.Box3().setFromBufferAttribute(g.attributes.position as THREE.BufferAttribute);
      rec(n + '#x', Math.abs(bb.max.x - spec.dividerCapHalf)); rec(n + '#x', Math.abs(bb.min.x + spec.dividerCapHalf));
      const yd = spec.height / 2 - spec.frameLip - DIVIDER_END_GAP; rec(n + '#y', Math.abs(bb.max.y - yd)); rec(n + '#y', Math.abs(bb.min.y + yd));
    }
  }
  // global assembly extents: glass + outer frame bbox in plane
  const bb = new THREE.Box3();
  for (const m of levelMeshes(root, 'LOD0')) if (/Glass|OuterFrame/.test(m.name)) bb.union(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute));
  rec('assembly#width', Math.abs((bb.max.x - bb.min.x) - spec.width)); rec('assembly#height', Math.abs((bb.max.y - bb.min.y) - spec.height));
  const maxErrorMm = Math.max(...Object.values(parts).map(p => p.maxMm));
  return { pass: maxErrorMm <= tolMm, toleranceMm: tolMm, maxErrorMm, parts, provisional: true, note: 'Compared against PROVISIONAL OpeningSpec (ASSET_001 absent). Assembly-level fit is a pending integration test (PI-01).' };
}

// ------------------------------------------------------------------ geometry validation
export interface GeoReport { pass: boolean; degenerate: number; nan: number; badNormals: number; nonUnitNormals: number; intersections: number; zfight: number; zeroAreaEdgeCases: number; perMesh: Record<string, { tris: number; boundaryEdges: number; nonManifold: number }>; intersectionPairs: string[] }
const EPS_AREA = 1e-10;
function tri(g: THREE.BufferGeometry, t: number) {
  const p = verts(g), i = g.index!.array; const r: THREE.Vector3[] = [];
  for (let k = 0; k < 3; k++) r.push(new THREE.Vector3().fromArray(p, i[t * 3 + k] * 3)); return r;
}
/** Triangle-triangle overlap by SAT; shared edges/vertices (touching) are NOT counted unless interpenetrating by > tol. */
export function trisIntersect(A: THREE.Vector3[], B: THREE.Vector3[], tol = 1e-6): boolean {
  const axes: THREE.Vector3[] = [];
  const nA = new THREE.Vector3().subVectors(A[1], A[0]).cross(new THREE.Vector3().subVectors(A[2], A[0])).normalize();
  const nB = new THREE.Vector3().subVectors(B[1], B[0]).cross(new THREE.Vector3().subVectors(B[2], B[0])).normalize();
  axes.push(nA, nB);
  const eA = [0, 1, 2].map(i => new THREE.Vector3().subVectors(A[(i + 1) % 3], A[i])), eB = [0, 1, 2].map(i => new THREE.Vector3().subVectors(B[(i + 1) % 3], B[i]));
  for (const a of eA) for (const b of eB) { const c = new THREE.Vector3().crossVectors(a, b); if (c.lengthSq() > 1e-18) axes.push(c.normalize()); }
  for (const ax of axes) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of A) { const d = v.dot(ax); a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
    for (const v of B) { const d = v.dot(ax); b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
    if (a1 <= b0 + tol || b1 <= a0 + tol) return false;
  }
  return true;
}
export function validateWindshieldGeometry(root: RootLike, opts: { intentional?: [string, string][] } = {}): GeoReport {
  const rep: GeoReport = { pass: false, degenerate: 0, nan: 0, badNormals: 0, nonUnitNormals: 0, intersections: 0, zfight: 0, zeroAreaEdgeCases: 0, perMesh: {}, intersectionPairs: [] };
  const all: Record<string, THREE.Mesh[]> = st(root).meshes;
  for (const lod of ['LOD0', 'LOD1', 'LOD2']) for (const m of all[lod]) {
    const g = m.geometry, p = verts(g), nn = g.attributes.normal.array as Float32Array, idx = g.index!.array, nt = idx.length / 3;
    for (let i = 0; i < p.length; i++) if (!Number.isFinite(p[i])) rep.nan++;
    for (let i = 0; i < nn.length; i += 3) if (Math.abs(Math.hypot(nn[i], nn[i + 1], nn[i + 2]) - 1) > 1e-3) rep.nonUnitNormals++;
    const edges = new Map<string, number>();
    const key = (i: number) => `${Math.round(p[i * 3] * 1e6)},${Math.round(p[i * 3 + 1] * 1e6)},${Math.round(p[i * 3 + 2] * 1e6)}`;
    for (let t = 0; t < nt; t++) {
      const [a, b, c] = tri(g, t), n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      const area = n.length() / 2; if (area < EPS_AREA) rep.degenerate++;
      else { n.normalize(); let vn = new THREE.Vector3(); for (let k = 0; k < 3; k++) vn.x += nn[idx[t * 3 + k] * 3], vn.y += nn[idx[t * 3 + k] * 3 + 1], vn.z += nn[idx[t * 3 + k] * 3 + 2]; if (n.dot(vn) <= 0) rep.badNormals++; }
      for (let e = 0; e < 3; e++) { const ka = key(idx[t * 3 + e]), kb = key(idx[t * 3 + (e + 1) % 3]), k = ka < kb ? ka + '|' + kb : kb + '|' + ka; edges.set(k, (edges.get(k) ?? 0) + 1); }
    }
    let bnd = 0, nm = 0; for (const c of edges.values()) { if (c === 1) bnd++; else if (c > 2) nm++; }
    rep.perMesh[`${lod}:${m.name}`] = { tris: nt, boundaryEdges: bnd, nonManifold: nm };
  }
  // inter-mesh intersection + coplanar overlap (ALL LOD levels, distinct meshes)
  const ok = (a: string, b: string) => (opts.intentional ?? []).some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  for (const lodName of ['LOD0', 'LOD1', 'LOD2']) { const L0 = all[lodName];
  for (let i = 0; i < L0.length; i++) for (let j = i + 1; j < L0.length; j++) {
    const A = L0[i], B = L0[j]; if (ok(A.name, B.name)) continue;
    const bA = new THREE.Box3().setFromBufferAttribute(A.geometry.attributes.position as THREE.BufferAttribute).expandByScalar(0.0006);
    const bB = new THREE.Box3().setFromBufferAttribute(B.geometry.attributes.position as THREE.BufferAttribute);
    if (!bA.intersectsBox(bB)) continue;
    const na = A.geometry.index!.count / 3, nb = B.geometry.index!.count / 3;
    const tA: THREE.Vector3[][] = [], tB: THREE.Vector3[][] = [];
    for (let t = 0; t < na; t++) tA.push(tri(A.geometry, t)); for (let t = 0; t < nb; t++) tB.push(tri(B.geometry, t));
    const boxes = (ts: THREE.Vector3[][]) => ts.map(v => new THREE.Box3().setFromPoints(v));
    const bxA = boxes(tA), bxB = boxes(tB);
    for (let a = 0; a < na; a++) for (let b = 0; b < nb; b++) {
      if (!bxA[a].clone().expandByScalar(0.0006).intersectsBox(bxB[b])) continue;
      if (trisIntersect(tA[a], tB[b])) { rep.intersections++; if (rep.intersectionPairs.length < 12) rep.intersectionPairs.push(`${A.name}[${a}]x${B.name}[${b}]`); continue; }
      // z-fighting: parallel, coplanar within 0.5 mm, and overlapping footprint
      const n1 = new THREE.Vector3().subVectors(tA[a][1], tA[a][0]).cross(new THREE.Vector3().subVectors(tA[a][2], tA[a][0])).normalize();
      const n2 = new THREE.Vector3().subVectors(tB[b][1], tB[b][0]).cross(new THREE.Vector3().subVectors(tB[b][2], tB[b][0])).normalize();
      if (Math.abs(n1.dot(n2)) > 0.9995) {
        const d = Math.max(...tB[b].map(v => Math.abs(n1.dot(v.clone().sub(tA[a][0])))));
        if (d < 0.0005) { // footprint overlap test: any B vertex / centroid strictly inside A projected
          const cen = tB[b].reduce((q, v) => q.add(v), new THREE.Vector3()).multiplyScalar(1 / 3);
          const tri3 = new THREE.Triangle(tA[a][0], tA[a][1], tA[a][2]);
          const cl = new THREE.Vector3(); tri3.closestPointToPoint(cen, cl); if (cl.distanceTo(cen) < 0.0005) { rep.zfight++; if (rep.intersectionPairs.length < 12) rep.intersectionPairs.push(`ZF ${A.name}[${a}]~${B.name}[${b}] d=${(d*1000).toFixed(3)}mm`); }
        }
      }
    }
  }
  }
  rep.pass = rep.degenerate === 0 && rep.nan === 0 && rep.badNormals === 0 && rep.nonUnitNormals === 0 && rep.intersections === 0 && rep.zfight === 0;
  return rep;
}

// ------------------------------------------------------------------ visibility
export interface VisReport { pass: boolean; eye: [number, number, number]; clearAreaFraction: number; dividerHorizontalFovFraction: number; sealVisibleMm: { outer: number; divider: number }; dividerVisibleMm: number; fritMm: number; provisionalEye: true }
/** Eye position in the vehicle frame relative to root origin (PROVISIONAL driver eye). */
export const PROVISIONAL_DRIVER_EYE: [number, number, number] = [0.45, -0.1, -0.9];
export function validateWindshieldVisibility(root: RootLike, eye: [number, number, number] = PROVISIONAL_DRIVER_EYE, hFovDeg = 90): VisReport {
  const spec: OpeningSpec = st(root).spec, hw = spec.width / 2, hh = spec.height / 2;
  // clear area = pane area minus (frit band ∪ seal) using analytic sdf, sampled 4 mm grid; divider cap removes its width in addition
  const step = 0.004; let open = 0, clear = 0;
  for (let y = -hh + step / 2; y < hh; y += step) for (let x = -hw + step / 2; x < hw; x += step) {
    if (windowSdf(spec, x, y) > 0) continue; open++;
    const inPane = Math.min(paneSdf(spec, 1, x, y), paneSdf(spec, -1, x, y));
    const blocked = inPane > -Math.max(spec.sealWidth, spec.frameLip) || Math.abs(x) < spec.dividerCapHalf;
    if (!blocked) clear++;
  }
  // divider occlusion from eye (plane frame distance along the glass normal)
  const tilt = THREE.MathUtils.degToRad(spec.tiltDeg), n = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
  const dist = Math.abs(new THREE.Vector3(...eye).dot(n)) || 0.9;
  const dividerFov = THREE.MathUtils.radToDeg(2 * Math.atan(spec.dividerCapHalf / dist)) / hFovDeg;
  const clearFrac = clear / open;
  return { pass: clearFrac >= 0.85 && dividerFov <= 0.04, eye, clearAreaFraction: clearFrac, dividerHorizontalFovFraction: dividerFov, sealVisibleMm: { outer: (spec.sealWidth - spec.frameLip) * 1000, divider: (spec.sealWidth - (spec.dividerCapHalf - spec.dividerGap / 2)) * 1000 }, dividerVisibleMm: spec.dividerCapHalf * 2000, fritMm: spec.fritWidth * 1000, provisionalEye: true };
}
