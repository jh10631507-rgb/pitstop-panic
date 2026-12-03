// Supervisor independent geometry measurement (node). Does NOT use validate.ts / spec sdf helpers.
import * as THREE from 'three';
import * as W from '../../src/index.ts';
const out: any = {};
const root = W.createMegaRVWindshield({ seed: 1337, textures: false });
const L: Record<string, THREE.Mesh[]> = (root.userData.windshield as any).meshes;
const P = (m: THREE.Mesh) => m.geometry.attributes.position.array as Float32Array;
const IX = (m: THREE.Mesh) => Array.from(m.geometry.index!.array as any) as number[];
const by = (lod: string, n: string) => L[lod].find(m => m.name.startsWith(n) && (lod==='LOD0' ? !/_LOD/.test(m.name) : true))!;
// ---- V2 fit: own rounded-quad distance (independent of src/spec.ts helpers), spec numbers re-entered from the amended baseline
const S: any = (W.getState(root) as any).spec;
const hh = S.height / 2, bb2 = S.width / 2, tt = S.topWidth / 2, g = S.dividerGap / 2;
type V = [number, number];
function roundedQuad(P: V[], R: number[]) {
  const n = P.length, cen: V[] = [], tp: V[][] = [];
  const nrm = (a: V, b: V): V => { const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy); return [dy / l, -dx / l]; };
  for (let i = 0; i < n; i++) {
    const p0 = P[(i + n - 1) % n], p1 = P[i], p2 = P[(i + 1) % n]; const n0 = nrm(p0, p1), n1 = nrm(p1, p2); const r = R[i];
    // centre c satisfies (c - p1).n0 = -r and (c - p1).n1 = -r
    const det = n0[0] * n1[1] - n0[1] * n1[0]; const cx = p1[0] + (-r * n1[1] + r * n0[1]) / det, cy = p1[1] + (-r * n0[0] * 0 + (-r * n0[0] + r * n1[0]) * 1) / det * 0;
    // solve 2x2 properly
    const A = [[n0[0], n0[1]], [n1[0], n1[1]]]; const rhs = [-r + p1[0] * n0[0] + p1[1] * n0[1], -r + p1[0] * n1[0] + p1[1] * n1[1]];
    const d2 = A[0][0] * A[1][1] - A[0][1] * A[1][0]; const c: V = [(rhs[0] * A[1][1] - A[0][1] * rhs[1]) / d2, (A[0][0] * rhs[1] - rhs[0] * A[1][0]) / d2]; void cx; void cy;
    cen.push(c); tp.push([[c[0] + r * n0[0], c[1] + r * n0[1]], [c[0] + r * n1[0], c[1] + r * n1[1]]]);
  }
  return (x: number, y: number) => {
    let best = 1e9;
    for (let i = 0; i < n; i++) {
      // straight segment from end tangent point of corner i to start tangent point of corner i+1
      const a = tp[i][1], b = tp[(i + 1) % n][0]; const dx = b[0] - a[0], dy = b[1] - a[1]; const l2 = dx * dx + dy * dy; let t = ((x - a[0]) * dx + (y - a[1]) * dy) / l2; t = Math.max(0, Math.min(1, t)); best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
      // arc of corner i: only points whose direction from the centre lies between the two tangent directions
      const c = cen[i], v: V = [x - c[0], y - c[1]]; const u0: V = [tp[i][0][0] - c[0], tp[i][0][1] - c[1]], u1: V = [tp[i][1][0] - c[0], tp[i][1][1] - c[1]];
      const cr = (p: V, q: V) => p[0] * q[1] - p[1] * q[0];
      if (cr(u0, v) >= 0 && cr(v, u1) >= 0) best = Math.min(best, Math.abs(Math.hypot(v[0], v[1]) - R[i]));
    }
    return best;
  };
}
const fit: any = {};
for (const side of [1, -1]) {
  const m = by('LOD0', side === 1 ? 'WindshieldGlass_L' : 'WindshieldGlass_R'); const p = P(m);
  const pane = roundedQuad([[g, -hh], [bb2, -hh], [tt, hh], [g, hh]], [S.innerCornerRadius, S.cornerRadiusBottom, S.cornerRadiusTop, S.innerCornerRadius]);
  const idx = IX(m); const wall = new Set<number>();
  for (let t = 0; t < idx.length; t += 3) { const a = new THREE.Vector3().fromArray(p, idx[t] * 3), b = new THREE.Vector3().fromArray(p, idx[t + 1] * 3), c = new THREE.Vector3().fromArray(p, idx[t + 2] * 3); const n = b.sub(a).cross(c.sub(a)).normalize(); if (Math.abs(n.z) < 0.5) { wall.add(idx[t]); wall.add(idx[t + 1]); wall.add(idx[t + 2]); } }
  let mx = 0, minX = 9, maxX = -9, minY = 9, maxY = -9, zmin = 9, zmax = -9;
  for (const i of wall) { const x0 = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2]; const x = x0 * side; mx = Math.max(mx, pane(x, y)); minX = Math.min(minX, x0); maxX = Math.max(maxX, x0); minY = Math.min(minY, y); maxY = Math.max(maxY, y); const dz = Math.abs(z - (S.bowX * (1 - (x0 / bb2) ** 2) + S.bowY * (1 - (y / hh) ** 2))); zmin = Math.min(zmin, dz); zmax = Math.max(zmax, dz); }
  fit[m.name] = { wallVerts: wall.size, maxOutlineErrMm: mx * 1000, bboxX: [minX, maxX], bboxY: [minY, maxY], halfThicknessRangeMm: [zmin * 1000, zmax * 1000] };
}
out.fit = fit; out.spec = S;
// ---- vehicle-frame front/side orthographic extents of ALL meshes (LOD0), root tilt applied
root.updateMatrixWorld(true); const all = new THREE.Box3(); const gl = new THREE.Box3();
const rowsF: Record<string, [number, number]> = {};
for (const m of L.LOD0) { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); all.expandByPoint(v); if (m.name.startsWith('WindshieldGlass') || m.name.includes('Seal') || (m.name === 'WindshieldOuterFrame')) { const k = v.y.toFixed(3); const r = rowsF[k] ?? (rowsF[k] = [9, -9]); r[0] = Math.min(r[0], v.x); r[1] = Math.max(r[1], v.x); } } }
out.vehicleBBox = { w: all.max.x - all.min.x, h: all.max.y - all.min.y, d: all.max.z - all.min.z, aspectFront: (all.max.x - all.min.x) / (all.max.y - all.min.y) };
{ const glb = new THREE.Box3(); for (const m of L.LOD0) if (m.name === 'WindshieldGlass_L' || m.name === 'WindshieldGlass_R') { const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i++) glb.expandByPoint(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld)); } out.glassVehicleBBox = { w: glb.max.x - glb.min.x, h: glb.max.y - glb.min.y, aspect: (glb.max.x - glb.min.x) / (glb.max.y - glb.min.y) }; }
// width at top/bottom rows of the windowed outer frame (plane frame, straight-edge ends)
{ const f = by('LOD0', 'WindshieldOuterFrame'); const p = P(f); let xt = 0, xb = 0; for (let i = 0; i < p.length; i += 3) { if (Math.abs(p[i + 1] - hh) < 1e-6) xt = Math.max(xt, p[i]); if (Math.abs(p[i + 1] + hh) < 1e-6) xb = Math.max(xb, p[i]); } out.frameTopBottomHalfWidth = { top: xt, bottom: xb, ratioIfCornersIncluded: xt / xb }; }
// tilt: area-weighted glass front-face normal in vehicle frame
{ const n = new THREE.Vector3(); for (const nm of ['WindshieldGlass_L', 'WindshieldGlass_R']) { const m = by('LOD0', nm); const p = P(m), ix = IX(m); for (let t = 0; t < ix.length; t += 3) { const a = new THREE.Vector3().fromArray(p, ix[t] * 3), b = new THREE.Vector3().fromArray(p, ix[t + 1] * 3), c = new THREE.Vector3().fromArray(p, ix[t + 2] * 3); const cr = b.clone().sub(a).cross(c.clone().sub(a)); if (cr.z > 0 && Math.abs(cr.normalize().z) > 0.9) n.add(b.clone().sub(a).cross(c.clone().sub(a))); } } n.applyQuaternion(root.quaternion).normalize(); out.tiltDeg = Math.asin(n.y) * 180 / Math.PI; }
// divider + seal visible widths
{ const dv = by('LOD0', 'WindshieldCenterDivider'); const d = new THREE.Box3().setFromBufferAttribute(dv.geometry.attributes.position as any); out.dividerWidthMM = (d.max.x - d.min.x) * 1000; }
function xSpanAtY0(m: THREE.Mesh) { const p = P(m); const xs: number[] = []; for (let i = 0; i < p.length; i += 3) if (Math.abs(p[i + 1]) < 1e-9) xs.push(p[i]); return xs.sort((a, b) => a - b).map(v => +(v * 1000).toFixed(2)); }
out.sealL_xAtY0 = xSpanAtY0(by('LOD0', 'WindshieldRubberSeal_L')); out.frame_xAtY0 = xSpanAtY0(by('LOD0', 'WindshieldOuterFrame'));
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
