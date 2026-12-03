import * as THREE from 'three';
import { OpeningSpec, bow, paneSdf, windowSdf, windowQuad, quadBounds } from './spec.ts';
import { DIVIDER_END_GAP, SLEEVE_RIM, sealShift, sleeveShear } from './geometry.ts';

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
      for (const [x, y] of freeEdgeVertices(g)) { const d = paneSdf(spec, side as 1 | -1, x, y); const sh = sealShift(x); rec(n, Math.min(Math.abs(d - sh), Math.abs(d + (spec.sealWidth - sh)))); }
    } else if (n === 'WindshieldOuterFrame') {
      for (const [x, y0, z] of freeEdgeVertices(g)) { const y = z < 0 ? y0 + sleeveShear(spec) * z : y0; const d = windowSdf(spec, x, y); rec(n, Math.min(Math.abs(d + SLEEVE_RIM), Math.abs(d + spec.frameLip))); }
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
  for (const m of levelMeshes(root, 'LOD0')) if (/Glass/.test(m.name)) bb.union(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute));
  const wb = quadBounds(windowQuad(spec)); rec('assembly#width', Math.abs((bb.max.x - bb.min.x) - (wb.maxX - wb.minX))); rec('assembly#height', Math.abs((bb.max.y - bb.min.y) - (wb.maxY - wb.minY)));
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
export interface VisReport { pass: boolean; eye: [number, number, number]; clearAreaFraction: number; dividerHorizontalFovFraction: number; sealVisibleMm: { outer: number; divider: number }; dividerVisibleMm: number; fritMm: number; provisionalEye: true; method?: string }
/** Eye position in the vehicle frame relative to root origin (PROVISIONAL driver eye). */
export const PROVISIONAL_DRIVER_EYE: [number, number, number] = [0.45, -0.1, -0.9];
export function validateWindshieldVisibility(root: RootLike, eye: [number, number, number] = PROVISIONAL_DRIVER_EYE, hFovDeg = 90): VisReport {
  // Rasterise the REAL generated triangles (plane-frame XY projection) on an 4 mm grid:
  //   open  = cells covered by glass triangles; blocked = covered by seal/frame/divider triangles OR within fritWidth of the glass boundary.
  const spec: OpeningSpec = st(root).spec, hw = spec.width / 2, hh = spec.height / 2, cell = 0.004, nx = Math.ceil(spec.width / cell), ny = Math.ceil(spec.height / cell);
  const glass = new Uint8Array(nx * ny), cover = new Uint8Array(nx * ny);
  const fill = (m: THREE.Mesh, grid: Uint8Array) => {
    const p = m.geometry.attributes.position.array as Float32Array, ix = m.geometry.index!.array;
    const sx = (x: number) => (x + hw) / cell - 0.5, sy = (y: number) => (y + hh) / cell - 0.5;
    // perspective projection from the driver's eye onto the glass plane (z = 0): parts behind the glass (sleeve) project outward
    const pr = (i: number): number[] => { const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], k = (0 - eye[2]) / (z - eye[2]); return [eye[0] + (x - eye[0]) * k, eye[1] + (y - eye[1]) * k]; };
    for (let t = 0; t < ix.length; t += 3) {
      const A = pr(ix[t]), B = pr(ix[t + 1]), C = pr(ix[t + 2]);
      const den = (B[1] - C[1]) * (A[0] - C[0]) + (C[0] - B[0]) * (A[1] - C[1]); if (Math.abs(den) < 1e-12) continue;
      const x0 = Math.max(0, Math.floor(sx(Math.min(A[0], B[0], C[0])))), x1 = Math.min(nx - 1, Math.ceil(sx(Math.max(A[0], B[0], C[0])))), y0 = Math.max(0, Math.floor(sy(Math.min(A[1], B[1], C[1])))), y1 = Math.min(ny - 1, Math.ceil(sy(Math.max(A[1], B[1], C[1]))));
      for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
        const x = -hw + (i + 0.5) * cell, y = -hh + (j + 0.5) * cell;
        const a = ((B[1] - C[1]) * (x - C[0]) + (C[0] - B[0]) * (y - C[1])) / den, b = ((C[1] - A[1]) * (x - C[0]) + (A[0] - C[0]) * (y - C[1])) / den, c = 1 - a - b;
        if (a >= -1e-9 && b >= -1e-9 && c >= -1e-9) grid[j * nx + i] = 1;
      }
    }
  };
  for (const m of levelMeshes(root, 'LOD0')) { if (m.name.startsWith('WindshieldGlass')) fill(m, glass); else if (!/InnerFrame/.test(m.name)) fill(m, cover); }
  const rad = Math.ceil(spec.fritWidth / cell); let open = 0, clear = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (!glass[j * nx + i]) continue; open++;
    if (cover[j * nx + i]) continue;
    let frit = false;
    for (let dj = -rad; dj <= rad && !frit; dj++) for (let di = -rad; di <= rad; di++) {
      if (di * di + dj * dj > rad * rad) continue; const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny || !glass[jj * nx + ii]) { frit = true; break; }
    }
    if (!frit) clear++;
  }
  const div = levelMeshes(root, 'LOD0').find(m => m.name === 'WindshieldCenterDivider')!;
  const dbb = new THREE.Box3().setFromBufferAttribute(div.geometry.attributes.position as THREE.BufferAttribute);
  const gbb = new THREE.Box3().setFromBufferAttribute(levelMeshes(root, 'LOD0').find(m => m.name === 'WindshieldGlass_L')!.geometry.attributes.position as THREE.BufferAttribute);
  const tilt = THREE.MathUtils.degToRad(spec.tiltDeg), n = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
  const dist = Math.abs(new THREE.Vector3(...eye).dot(n)) || 0.9;
  const dividerFov = THREE.MathUtils.radToDeg(2 * Math.atan(dbb.max.x / dist)) / hFovDeg;
  const clearFrac = clear / (open + Math.round(spec.dividerGap * spec.height / (cell * cell)));
  // frit sits on the clear glass; the black band is counted as blocked. Divider cap covers the gap between panes (glass absent there) so it is not in `open`.
  return { pass: clearFrac >= 0.85 && dividerFov <= 0.04, eye, clearAreaFraction: clearFrac, dividerHorizontalFovFraction: dividerFov, sealVisibleMm: { outer: (spec.sealWidth - spec.frameLip) * 1000, divider: (spec.sealWidth - (dbb.max.x - gbb.min.x)) * 1000 }, dividerVisibleMm: (dbb.max.x - dbb.min.x) * 1000, fritMm: spec.fritWidth * 1000, provisionalEye: true, method: 'rasterised generated triangles, perspective-projected from the driver eye onto the glass plane + glass-boundary frit distance (4 mm grid)' } as VisReport;
}
