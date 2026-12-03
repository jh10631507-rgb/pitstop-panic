import * as THREE from 'three';
import { OpeningSpec, Side, bow, Quad, paneQuad, windowQuad, quadCorner, quadEdgeNormal } from './spec.ts';
export const DIVIDER_END_GAP = 0.0008;
/** inward reach of the sleeve's back rim (m) */
export const SLEEVE_RIM = 0.005;
/** the seal wraps the glass edge: its body starts this far OUTSIDE the glass boundary (m) */
export const SEAL_OUT = 0.003;
/** outward shift of the seal body at plane position x: 0 beside the divider, SEAL_OUT on the outer boundary (smooth blend over |x| 0.08..0.14 m) */
export const sealShift = (x: number) => SEAL_OUT * Math.min(1, Math.max(0, (Math.abs(x) - 0.08) / 0.06));
/** Edge wall of the glass samples a reserved clear texel patch (texture corner) so the thickness reads as glass, not frit. */
export const EDGE_UV: [number, number] = [0.012, 0.985];

export interface Detail {
  name: 'LOD0' | 'LOD1' | 'LOD2';
  glassOuterArc: number; glassInnerArc: number; glassMid: number; glassYMid: boolean; glassBack: boolean;
  sealOuterArc: number; sealInnerArc: number; sealMid: number; sealYMid: boolean; sealQuads: 3 | 2 | 1;
  frameArc: number; frameMid: number; frameYMid: boolean; frameQuads: 3 | 2 | 1; trim: boolean;
  dividerProfile: 'full' | 'simple' | 'box'; dividerSegs: number; lift: number; // lift: extra z clearance of seal/frame/divider over the coarser glass chords
}
export const DETAIL: Record<'LOD0' | 'LOD1' | 'LOD2', Detail> = {
  LOD0: { name: 'LOD0', glassOuterArc: 8, glassInnerArc: 4, glassMid: 1, glassYMid: true, glassBack: true,
    sealOuterArc: 8, sealInnerArc: 3, sealMid: 2, sealYMid: true, sealQuads: 3,
    frameArc: 8, frameMid: 2, frameYMid: true, frameQuads: 3, trim: true, dividerProfile: 'full', dividerSegs: 2, lift: 0 },
  LOD1: { name: 'LOD1', glassOuterArc: 4, glassInnerArc: 2, glassMid: 1, glassYMid: true, glassBack: true,
    sealOuterArc: 3, sealInnerArc: 2, sealMid: 1, sealYMid: true, sealQuads: 2,
    frameArc: 3, frameMid: 2, frameYMid: true, frameQuads: 2, trim: true, dividerProfile: 'simple', dividerSegs: 2, lift: 0.0025 },
  LOD2: { name: 'LOD2', glassOuterArc: 2, glassInnerArc: 1, glassMid: 1, glassYMid: false, glassBack: false,
    sealOuterArc: 2, sealInnerArc: 1, sealMid: 0, sealYMid: true, sealQuads: 1,
    frameArc: 2, frameMid: 1, frameYMid: true, frameQuads: 1, trim: false, dividerProfile: 'box', dividerSegs: 2, lift: 0.014 },
};

export interface Pt { x: number; y: number; nx: number; ny: number }
interface Outline { bottom: Pt[]; top: Pt[]; yMid: boolean; midR: Pt; midL: Pt }

function arcPts(q: Quad, i: number, n: number, dir: 1 | -1): Pt[] {
  const { c, r, a0, a1 } = quadCorner(q, i), out: Pt[] = [];
  for (let k = 0; k <= n; k++) { const f = dir > 0 ? a0 + (a1 - a0) * (k / n) : a1 - (a1 - a0) * (k / n), co = Math.cos(f), sn = Math.sin(f); out.push({ x: c[0] + r * co, y: c[1] + r * sn, nx: -co, ny: -sn }); }
  return out;
}
const lerpPts = (a: Pt, b: Pt, m: number, nx: number, ny: number): Pt[] => Array.from({ length: m }, (_, k) => { const f = (k + 1) / (m + 1); return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, nx, ny }; });
/** Rounded-quad boundary: bottom chain (left->right, CCW) + top chain (left->right, i.e. CW). nb=[P0,P1] arc counts, nt=[P3,P2]. */
function makeOutline(q: Quad, nb: [number, number], nt: [number, number], mids: number, yMid: boolean): Outline {
  const [e0x, e0y] = quadEdgeNormal(q, 0), [e1x, e1y] = quadEdgeNormal(q, 1), [e2x, e2y] = quadEdgeNormal(q, 2), [e3x, e3y] = quadEdgeNormal(q, 3);
  const A0 = arcPts(q, 0, nb[0], 1), A1 = arcPts(q, 1, nb[1], 1), A3 = arcPts(q, 3, nt[0], -1), A2 = arcPts(q, 2, nt[1], -1);
  const bottom = [...A0, ...lerpPts(A0[A0.length - 1], A1[0], mids, -e0x, -e0y), ...A1];
  const top = [...A3, ...lerpPts(A3[A3.length - 1], A2[0], mids, -e2x, -e2y), ...A2];
  const mid = (a: Pt, b: Pt, nx: number, ny: number): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, nx, ny });
  return { bottom, top, yMid, midR: mid(bottom[bottom.length - 1], top[top.length - 1], -e1x, -e1y), midL: mid(bottom[0], top[0], -e3x, -e3y) };
}
export function paneOutline(s: OpeningSpec, d: Detail, kind: 'glass' | 'seal'): Outline {
  const q = paneQuad(s);
  return kind === 'glass'
    ? makeOutline(q, [d.glassInnerArc, d.glassOuterArc], [d.glassInnerArc, d.glassOuterArc], d.glassMid, d.glassYMid)
    : makeOutline(q, [d.sealInnerArc, Math.ceil(d.sealOuterArc * 0.6)], [d.sealInnerArc, d.sealOuterArc], d.sealMid, d.sealYMid);
}
export function windowOutline(s: OpeningSpec, d: Detail): Outline {
  return makeOutline(windowQuad(s), [Math.ceil(d.frameArc * 0.6), Math.ceil(d.frameArc * 0.6)], [d.frameArc, d.frameArc], d.frameMid, d.frameYMid);
}
/** CCW (seen from +Z) closed loop incl. optional mid points of the side edges. */
export function loopOf(o: Outline): Pt[] {
  const L: Pt[] = [...o.bottom];
  if (o.yMid) L.push(o.midR);
  for (let i = o.top.length - 1; i >= 0; i--) L.push(o.top[i]);
  if (o.yMid) L.push(o.midL);
  return L;
}
function mirrorLoop(L: Pt[], side: Side): Pt[] {
  if (side === 1) return L;
  return L.map(p => ({ x: -p.x, y: p.y, nx: -p.nx, ny: p.ny })).reverse();
}

class Buf {
  pos: number[] = []; uv: number[] = []; idx: number[] = [];
  v(x: number, y: number, z: number, u: number, w: number) { this.pos.push(x, y, z); this.uv.push(u, w); return this.pos.length / 3 - 1; }
  tri(a: number, b: number, c: number) { this.idx.push(a, b, c); }
  geo(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
}
const uvOf = (s: OpeningSpec, x: number, y: number): [number, number] => [(x + s.width / 2) / s.width, (y + s.height / 2) / s.height];

/** Glass pane with real thickness: front surface, back surface and edge wall (closed volume). */
export function buildGlassPane(s: OpeningSpec, d: Detail, side: Side): THREE.BufferGeometry {
  const o = paneOutline(s, d, 'glass'), b = new Buf(), t2 = s.glassThickness / 2, sx = side;
  const M = o.bottom.length, ym = d.glassYMid;
  const ring = (zo: number, flip: boolean) => {
    const cols: number[][] = [];
    for (let i = 0; i < M; i++) {
      const col: number[] = [];
      const ys = ym ? [o.bottom[i], { x: (o.bottom[i].x + o.top[i].x) / 2, y: (o.bottom[i].y + o.top[i].y) / 2 } as Pt, o.top[i]] : [o.bottom[i], o.top[i]];
      for (const p of ys) { const x = sx * p.x, [u, w] = uvOf(s, x, p.y); col.push(b.v(x, p.y, bow(s, x, p.y) + zo, u, w)); }
      cols.push(col);
    }
    for (let i = 0; i < M - 1; i++) for (let j = 0; j < cols[i].length - 1; j++) {
      const a = cols[i][j], c = cols[i + 1][j], e = cols[i + 1][j + 1], f = cols[i][j + 1]; // CCW from +Z for side=+1
      const ccw = (sx === 1) !== flip;
      if (ccw) { b.tri(a, c, e); b.tri(a, e, f); } else { b.tri(a, e, c); b.tri(a, f, e); }
    }
  };
  ring(+t2, false);
  if (d.glassBack) ring(-t2, true);
  // edge wall
  const L = mirrorLoop(loopOf(o), side);
  const F: number[] = [], K: number[] = [];
  for (const p of L) { const x = p.x; F.push(b.v(x, p.y, bow(s, x, p.y) + t2, EDGE_UV[0], EDGE_UV[1])); K.push(b.v(x, p.y, bow(s, x, p.y) - t2, EDGE_UV[0], EDGE_UV[1])); }
  for (let j = 0; j < L.length; j++) { const k = (j + 1) % L.length; b.tri(F[j], K[j], K[k]); b.tri(F[j], K[k], F[k]); }
  const g = b.geo();
  g.userData.outline = L.map(p => [p.x, p.y]); // glass mid-surface boundary loop (x,y) for fit validation
  return g;
}

type Prof = { r: number; z: number }[];
/** Sweep a (r,z) profile along a CCW loop (r measured along the inward normal, z relative to glass mid-surface bow). */
function sweep(s: OpeningSpec, L: Pt[], prof: Prof, crestV = false, shift: (p: Pt) => number = () => 0): THREE.BufferGeometry {
  const b = new Buf(), N = L.length, K = prof.length - 1;
  let total = 0; const cum: number[] = [0];
  for (let j = 0; j < N; j++) { const q = L[(j + 1) % N]; total += Math.hypot(q.x - L[j].x, q.y - L[j].y); cum.push(total); }
  for (let k = 0; k < K; k++) {
    const ia: number[] = [], ib: number[] = [];
    for (let j = 0; j < N; j++) {
      const p = L[j];
      for (const [arr, pr] of [[ia, prof[k]], [ib, prof[k + 1]]] as [number[], { r: number; z: number }][]) {
        const rr = pr.r - shift(p), x = p.x + p.nx * rr, y = p.y + p.ny * rr;
        arr.push(b.v(x, y, bow(s, x, y) + pr.z, cum[j] / total * 8, crestV ? (K === 1 || k === 1 ? 0.5 : 0.1) : k / K));
      }
    }
    for (let j = 0; j < N; j++) { const q = (j + 1) % N; b.tri(ia[j], ia[q], ib[q]); b.tri(ia[j], ib[q], ib[j]);
      // seam: loop closes using index wrap (uv seam tolerated)
    }
  }
  const g = b.geo(); g.userData.outline = L.map(p => [p.x, p.y]); return g;
}
export function sealProfile(s: OpeningSpec, q: 3 | 2 | 1): Prof {
  const w = s.sealWidth;
  const full: Prof = [{ r: 0, z: 0.0040 }, { r: 0.0135, z: 0.0132 }, { r: 0.0245, z: 0.0125 }, { r: w, z: 0.0040 }];
  if (q === 3) return full;
  if (q === 2) return [full[0], full[1], full[3]];
  return [full[0], full[3]];
}
export function frameProfile(s: OpeningSpec, q: 3 | 2 | 1): Prof {
  const l = s.frameLip, D = s.frameDepth, o = 0.014;
  // sleeve (back -> front): back rim, outer wall, front flange, lip. r<0 = outside the glass edge.
  const full: Prof = [{ r: SLEEVE_RIM, z: -D }, { r: -o, z: -D + 0.034 }, { r: -o, z: 0.012 }, { r: -0.004, z: 0.0205 }, { r: l, z: 0.0205 }, { r: l, z: 0.0165 }];
  if (q === 3) return full;
  if (q === 2) return [full[0], full[1], full[2], full[4], full[5]];
  return [full[1], full[2], full[4]];
}
export function buildSeal(s: OpeningSpec, d: Detail, side: Side): THREE.BufferGeometry {
  return sweep(s, mirrorLoop(loopOf(paneOutline(s, d, 'seal')), side), sealProfile(s, d.sealQuads).map(p => ({ r: p.r, z: p.z + d.lift })), true, p => sealShift(p.x));
}
/** The frame sleeve runs horizontally (vehicle -Z) so it never projects below the ring in front view: plane-frame shear y += tan(tilt) * (-z) for z < 0. */
export const sleeveShear = (s: OpeningSpec) => Math.tan(THREE.MathUtils.degToRad(s.tiltDeg));
export function buildOuterFrame(s: OpeningSpec, d: Detail): THREE.BufferGeometry {
  const g = sweep(s, loopOf(windowOutline(s, d)), frameProfile(s, d.frameQuads).map(p => ({ r: p.r, z: p.z + d.lift * 1.6 })));
  const pos = g.attributes.position as THREE.BufferAttribute, k = d.name === 'LOD1' ? 0 : sleeveShear(s); // coarse LODs keep the plane-normal sleeve (long non-planar quads would cut the glass)
  for (let i = 0; i < pos.count; i++) { const z = pos.getZ(i); if (z < 0) pos.setY(i, pos.getY(i) - k * z); }
  g.computeVertexNormals(); return g;
}
export function buildInnerTrim(s: OpeningSpec, d: Detail): THREE.BufferGeometry {
  const prof: Prof = [{ r: 0.026, z: -0.016 }, { r: 0, z: -0.016 }]; // flat rear trim plate (faces the cabin)
  const o = makeOutline(windowQuad(s), [3, 3], [4, 4], d.frameMid, d.frameYMid);
  return sweep(s, loopOf(o), prof);
}
export function dividerPolygon(s: OpeningSpec, kind: 'full' | 'simple' | 'box'): [number, number][] {
  const a = s.dividerStemHalf, c = s.dividerCapHalf;
  if (kind === 'box') return [[-c, 0.008], [c, 0.008], [c, 0.0175], [-c, 0.0175]];
  const full = kind === 'full';
  return full
    ? [[-a, -0.006], [a, -0.006], [a, 0.0115], [c, 0.0120], [c, 0.0160], [a - 0.0002, 0.0200], [-(a - 0.0002), 0.0200], [-c, 0.0160], [-c, 0.0120], [-a, 0.0115]]
    : [[-a, -0.006], [a, -0.006], [a, 0.0115], [c, 0.0125], [c, 0.0175], [-c, 0.0175], [-c, 0.0125], [-a, 0.0115]];
}
export function buildDivider(s: OpeningSpec, d: Detail): THREE.BufferGeometry {
  const poly = dividerPolygon(s, d.dividerProfile).map(([x, z]) => [x, z + (z > 0 ? d.lift : -d.lift)] as [number, number]), b = new Buf();
  const yd = s.height / 2 - s.frameLip - DIVIDER_END_GAP, S = d.dividerSegs, n = poly.length;
  // per profile edge separate vertices for crisp edges (smooth along y)
  for (let k = 0; k < n; k++) {
    const p = poly[k], q = poly[(k + 1) % n];
    const va: number[] = [], vb: number[] = [];
    for (let i = 0; i <= S; i++) {
      const y = -yd + (2 * yd) * i / S, z0 = bow(s, 0, y);
      va.push(b.v(p[0], y, z0 + p[1], (p[0] + 0.03) / 0.06, i / S));
      vb.push(b.v(q[0], y, z0 + q[1], (q[0] + 0.03) / 0.06, i / S));
    }
    for (let i = 0; i < S; i++) { b.tri(va[i], va[i + 1], vb[i + 1]); b.tri(va[i], vb[i + 1], vb[i]); }
  }
  // end caps (winding chosen from the polygon's own orientation so normals point out of the volume)
  const tris = THREE.ShapeUtils.triangulateShape(poly.map(p => new THREE.Vector2(p[0], p[1])), []);
  for (const [yy, up] of [[-yd, false], [yd, true]] as [number, boolean][]) {
    const z0 = bow(s, 0, yy), base = b.pos.length / 3;
    for (const p of poly) b.v(p[0], yy, z0 + p[1], (p[0] + 0.03) / 0.06, 0.5);
    for (const [i0, i1, i2] of tris) {
      const A = poly[i0], B = poly[i1], C = poly[i2];
      const ny = (B[1] - A[1]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[1] - A[1]); // (u x v)_y
      if ((ny > 0) === up) b.tri(base + i0, base + i1, base + i2); else b.tri(base + i0, base + i2, base + i1);
    }
  }
  return b.geo();
}
