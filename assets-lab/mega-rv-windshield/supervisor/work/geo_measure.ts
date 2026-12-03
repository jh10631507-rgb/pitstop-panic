// Supervisor independent geometry measurement (node). Does NOT use validate.ts / spec sdf helpers.
import * as THREE from 'three';
import * as W from '../../src/index.ts';
const out: any = {};
const root = W.createMegaRVWindshield({ seed: 1337, textures: false });
const L: Record<string, THREE.Mesh[]> = (root.userData.windshield as any).meshes;
const P = (m: THREE.Mesh) => m.geometry.attributes.position.array as Float32Array;
const IX = (m: THREE.Mesh) => Array.from(m.geometry.index!.array as any) as number[];
const by = (lod: string, n: string) => L[lod].find(m => m.name.startsWith(n) && (lod==='LOD0' ? !/_LOD/.test(m.name) : true))!;
// ---- fit: glass wall vertices vs independently derived rounded-rect (hw=1.2,hh=0.6,Ro=0.11,gap/2=0.02,Ri=0.04)
function dRR(x: number, y: number, cx: number, hx: number, hy: number, r: number) { const qx = Math.abs(x - cx) - (hx - r), qy = Math.abs(y) - (hy - r); return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r; }
const hw = 1.2, hh = 0.6, Ro = 0.11, Ri = 0.04, g = 0.02;
const bow = (x: number, y: number) => 0.03 * (1 - (x / hw) ** 2) + 0.008 * (1 - (y / hh) ** 2);
const fit: any = {};
for (const side of [1, -1]) {
  const m = by('LOD0', side === 1 ? 'WindshieldGlass_L' : 'WindshieldGlass_R'); const p = P(m);
  let mx = 0, minX = 9, maxX = -9, minY = 9, maxY = -9, zmin = 9, zmax = -9, nw = 0;
  // wall vertices: those whose |z-bow| ==3.5mm and lie on the outline, determine by boundary-edge approach: vertices incident to near-in-plane tris
  const idx = IX(m);
  const wall = new Set<number>();
  for (let t = 0; t < idx.length; t += 3) { const a = new THREE.Vector3().fromArray(p, idx[t] * 3), b = new THREE.Vector3().fromArray(p, idx[t + 1] * 3), c = new THREE.Vector3().fromArray(p, idx[t + 2] * 3); const n = b.sub(a).cross(c.sub(a)).normalize(); if (Math.abs(n.z) < 0.5) { wall.add(idx[t]); wall.add(idx[t + 1]); wall.add(idx[t + 2]); } }
  for (const i of wall) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; nw++;
    // outline: outer edge side x>0 -> corner radius Ro, inner (divider) side -> Ri; compute min over both models by lx sign
    const lx = x * side; const cx = side * (g + hw) / 2, hx = (hw - g) / 2; const r = (lx - (g + hw) / 2) > 0 ? Ro : Ri;
    mx = Math.max(mx, Math.abs(dRR(x, y, cx, hx, hh, r)));
    minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    const dz = Math.abs(z - bow(x, y)); zmin = Math.min(zmin, dz); zmax = Math.max(zmax, dz);
  }
  fit[m.name] = { wallVerts: nw, maxOutlineErrMm: mx * 1000, bboxX: [minX, maxX], bboxY: [minY, maxY], widthM: maxX - minX, halfThicknessRangeMm: [zmin * 1000, zmax * 1000] };
}
out.fit = fit;
// ---- bbox of everything in windshield plane
const bb = new THREE.Box3(); for (const m of L.LOD0) if (/Glass|OuterFrame/.test(m.name)) bb.union(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as any));
out.assemblyBBoxMM = { w: (bb.max.x - bb.min.x) * 1000, h: (bb.max.y - bb.min.y) * 1000 };
// ---- divider projected width from geometry
const dv = by('LOD0', 'WindshieldCenterDivider'); const dbb = new THREE.Box3().setFromBufferAttribute(dv.geometry.attributes.position as any);
out.dividerWidthMM = (dbb.max.x - dbb.min.x) * 1000; out.dividerHeightMM = (dbb.max.y - dbb.min.y) * 1000;
// ---- seal L: visible width at x-mid-height (y=0): seal xs along y=0 plane; frame lip xs
function xSpanAtY0(m: THREE.Mesh) { const p = P(m); const xs: number[] = []; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1]) < 1e-9) xs.push(p[i]); return xs.sort((a, b) => a - b); }
out.sealL_xAtY0 = xSpanAtY0(by('LOD0', 'WindshieldRubberSeal_L')).map(v => +(v * 1000).toFixed(2));
out.frame_xAtY0 = xSpanAtY0(by('LOD0', 'WindshieldOuterFrame')).map(v => +(v * 1000).toFixed(2));
// seal width uniformity: for each seal boundary-vertex distance (inner loop) to outline via dRR
{
  const m = by('LOD0', 'WindshieldRubberSeal_L'); const p = P(m); const ds: number[] = [];
  for (let i = 0; i < p.length; i += 3) { const x = p[i], y = p[i + 1]; const cx = (g + hw) / 2, hx = (hw - g) / 2; const r = x > (g + hw) / 2 ? Ro : Ri; ds.push(-dRR(x, y, cx, hx, hh, r)); }
  const maxd = Math.max(...ds); out.sealL_maxInsetMM = maxd * 1000;
}
// ---- topology/degenerate/normal audits for all LODs
const audit: any = {};
for (const lod of ['LOD0', 'LOD1', 'LOD2']) for (const m of L[lod]) {
  const p = P(m), idx = IX(m), n = m.geometry.attributes.normal.array as Float32Array; let deg = 0, dupTri = 0, badN = 0, nan = 0, unit = 0, minArea = 1e9; const seen = new Set<string>(); const edge = new Map<string, number>();
  const key = (i: number) => [0, 1, 2].map(k => Math.round(p[i * 3 + k] * 1e6)).join(',');
  for (const v of p) if (!Number.isFinite(v)) nan++;
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map(k => new THREE.Vector3().fromArray(p, idx[t + k] * 3)); const cr = b.clone().sub(a).cross(c.clone().sub(a)); const ar = cr.length() / 2; minArea = Math.min(minArea, ar); if (ar < 1e-10) deg++;
    const ks = [0, 1, 2].map(k => key(idx[t + k])); if (new Set(ks).size < 3) deg++;
    const sk = [...ks].sort().join('|'); if (seen.has(sk)) dupTri++; seen.add(sk);
    const fn = cr.clone().normalize(); const vn = new THREE.Vector3(); for (let k = 0; k < 3; k++) vn.add(new THREE.Vector3().fromArray(n, idx[t + k] * 3)); if (fn.dot(vn) <= 0) badN++;
    for (let e = 0; e < 3; e++) { const A = ks[e], B = ks[(e + 1) % 3]; const k = A < B ? A + '>' + B : B + '>' + A; edge.set(k, (edge.get(k) ?? 0) + 1); }
  }
  for (let i = 0; i < n.length; i += 3) if (Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1) > 1e-3) unit++;
  let bnd = 0, nm = 0; for (const c of edge.values()) { if (c === 1) bnd++; if (c > 2) nm++; }
  audit[lod + ':' + m.name] = { tris: idx.length / 3, deg, dupTri, badN, nan, nonUnit: unit, minAreaMM2: minArea * 1e6, boundaryEdges: bnd, nonManifold: nm };
}
out.audit = audit;
// ---- Moller-free SAT intersection across meshes AND within non-adjacent tris, all LODs
function tris(m: THREE.Mesh) { const p = P(m), idx = IX(m); const r: THREE.Vector3[][] = []; for (let t = 0; t < idx.length; t += 3) r.push([0, 1, 2].map(k => new THREE.Vector3().fromArray(p, idx[t + k] * 3))); return r; }
function sat(A: THREE.Vector3[], B: THREE.Vector3[], tol: number) {
  const ax: THREE.Vector3[] = []; const nA = A[1].clone().sub(A[0]).cross(A[2].clone().sub(A[0])).normalize(), nB = B[1].clone().sub(B[0]).cross(B[2].clone().sub(B[0])).normalize(); ax.push(nA, nB);
  const eA = [0, 1, 2].map(i => A[(i + 1) % 3].clone().sub(A[i])), eB = [0, 1, 2].map(i => B[(i + 1) % 3].clone().sub(B[i]));
  for (const a of eA) for (const b of eB) { const c = a.clone().cross(b); if (c.lengthSq() > 1e-18) ax.push(c.normalize()); }
  for (const x of ax) { let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (const v of A) { const d = v.dot(x); a0 = Math.min(a0, d); a1 = Math.max(a1, d); } for (const v of B) { const d = v.dot(x); b0 = Math.min(b0, d); b1 = Math.max(b1, d); } if (a1 <= b0 + tol || b1 <= a0 + tol) return false; } return true;
}
const hits: any = {};
for (const lod of ['LOD0', 'LOD1', 'LOD2']) {
  const ms = L[lod]; const T = ms.map(tris); const BX = T.map(ts => ts.map(v => new THREE.Box3().setFromPoints(v)));
  let inter = 0, self = 0; const ex: string[] = [];
  for (let i = 0; i < ms.length; i++) for (let j = i; j < ms.length; j++) {
    for (let a = 0; a < T[i].length; a++) for (let b = (i === j ? a + 1 : 0); b < T[j].length; b++) {
      if (!BX[i][a].intersectsBox(BX[j][b])) continue;
      if (i === j) { const ka = new Set(T[i][a].map(v => v.toArray().map(q => Math.round(q * 1e6)).join())); if (T[j][b].some(v => ka.has(v.toArray().map(q => Math.round(q * 1e6)).join()))) continue; }
      if (sat(T[i][a], T[j][b], 1e-7)) { if (i === j) self++; else inter++; if (ex.length < 8) ex.push(`${ms[i].name}[${a}]x${ms[j].name}[${b}]`); }
    }
  }
  hits[lod] = { interMesh: inter, selfNonAdjacent: self, ex };
}
out.intersections = hits;
// ---- coplanar overlap (z-fight): different meshes, normals parallel, plane distance <0.5mm, overlapping footprint(centroid closest <0.5mm)
const zf: any = {};
for (const lod of ['LOD0', 'LOD1', 'LOD2']) {
  const ms = L[lod]; const T = ms.map(tris); let c = 0; const ex: string[] = [];
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) for (let a = 0; a < T[i].length; a++) { const A = T[i][a]; const nA = A[1].clone().sub(A[0]).cross(A[2].clone().sub(A[0])).normalize(); const tr = new THREE.Triangle(...A);
    for (let b = 0; b < T[j].length; b++) { const B = T[j][b]; const nB = B[1].clone().sub(B[0]).cross(B[2].clone().sub(B[0])).normalize(); if (Math.abs(nA.dot(nB)) < 0.999) continue; const d = Math.max(...B.map(v => Math.abs(nA.dot(v.clone().sub(A[0]))))); if (d > 0.0005) continue; const cen = B[0].clone().add(B[1]).add(B[2]).multiplyScalar(1 / 3); const cl = new THREE.Vector3(); tr.closestPointToPoint(cen, cl); if (cl.distanceTo(cen) < 1e-4) { c++; if (ex.length < 5) ex.push(`${ms[i].name}[${a}]~${ms[j].name}[${b}] d=${(d * 1000).toFixed(3)}mm`); } } }
  zf[lod] = { coplanarOverlaps: c, ex };
}
out.zfight = zf;
// ---- min separation between meshes near-parallel (potential depth-precision z-fight): min plane gap seal vs glass top etc.
console.log(JSON.stringify(out, null, 1));
