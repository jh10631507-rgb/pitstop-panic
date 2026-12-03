// tools/sil_tris_src.ts
import * as THREE8 from "three";

// src/index.ts
import * as THREE7 from "three";

// src/spec.ts
var DEFAULT_OPENING = {
  id: "OPENING_PROVISIONAL_V2",
  provisional: true,
  width: 2.4,
  topWidth: 2.12,
  height: 0.96,
  cornerRadiusTop: 0.14,
  cornerRadiusBottom: 0.08,
  innerCornerRadius: 0.04,
  dividerGap: 0.04,
  tiltDeg: 22,
  bowX: 0.03,
  bowY: 8e-3,
  glassThickness: 7e-3,
  sealWidth: 0.03,
  frameLip: 8e-3,
  frameDepth: 0.18,
  dividerStemHalf: 0.0192,
  dividerCapHalf: 0.0235,
  fritWidth: 0.032
};
function bow(s, x, y) {
  const hw = s.width / 2, hh = s.height / 2;
  return s.bowX * (1 - (x / hw) ** 2) + s.bowY * (1 - (y / hh) ** 2);
}
function windowQuad(s) {
  const hh = s.height / 2, b = s.width / 2, t = s.topWidth / 2;
  return { P: [[-b, -hh], [b, -hh], [t, hh], [-t, hh]], R: [s.cornerRadiusBottom, s.cornerRadiusBottom, s.cornerRadiusTop, s.cornerRadiusTop] };
}
function paneQuad(s) {
  const hh = s.height / 2, g = s.dividerGap / 2, b = s.width / 2, t = s.topWidth / 2;
  return { P: [[g, -hh], [b, -hh], [t, hh], [g, hh]], R: [s.innerCornerRadius, s.cornerRadiusBottom, s.cornerRadiusTop, s.innerCornerRadius] };
}
var edgeN = (P, i) => {
  const a = P[i], b = P[(i + 1) % P.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
  return [dy / l, -dx / l];
};
function quadEdgeNormal(q, i) {
  return edgeN(q.P, (i % 4 + 4) % 4);
}
function quadCorner(q, i) {
  const n0 = edgeN(q.P, (i + 3) % 4), n1 = edgeN(q.P, i), r = q.R[i], k = -r / (1 + n0[0] * n1[0] + n0[1] * n1[1]);
  const c = [q.P[i][0] + k * (n0[0] + n1[0]), q.P[i][1] + k * (n0[1] + n1[1])];
  const a0 = Math.atan2(n0[1], n0[0]);
  let a1 = Math.atan2(n1[1], n1[0]);
  while (a1 < a0) a1 += 2 * Math.PI;
  return { c, r, a0, a1 };
}
function quadInset(q, d) {
  const L = q.P.map((_, i) => {
    const n = edgeN(q.P, i), p = q.P[i];
    return { n, c: n[0] * p[0] + n[1] * p[1] - d };
  });
  const P = q.P.map((_, i) => {
    const A = L[(i + 3) % 4], B = L[i], det = A.n[0] * B.n[1] - A.n[1] * B.n[0];
    return [(A.c * B.n[1] - A.n[1] * B.c) / det, (A.n[0] * B.c - A.c * B.n[0]) / det];
  });
  return { P, R: q.R.map((r) => Math.max(r - d, 4e-3)) };
}

// src/geometry.ts
import * as THREE from "three";
var DIVIDER_END_GAP = 8e-4;
var SLEEVE_RIM = 5e-3;
var EDGE_UV = [0.012, 0.985];
var DETAIL = {
  LOD0: {
    name: "LOD0",
    glassOuterArc: 8,
    glassInnerArc: 4,
    glassMid: 1,
    glassYMid: true,
    glassBack: true,
    sealOuterArc: 8,
    sealInnerArc: 3,
    sealMid: 2,
    sealYMid: true,
    sealQuads: 3,
    frameArc: 8,
    frameMid: 2,
    frameYMid: true,
    frameQuads: 3,
    trim: true,
    dividerProfile: "full",
    dividerSegs: 2,
    lift: 0
  },
  LOD1: {
    name: "LOD1",
    glassOuterArc: 4,
    glassInnerArc: 2,
    glassMid: 1,
    glassYMid: true,
    glassBack: true,
    sealOuterArc: 3,
    sealInnerArc: 2,
    sealMid: 1,
    sealYMid: true,
    sealQuads: 2,
    frameArc: 3,
    frameMid: 2,
    frameYMid: true,
    frameQuads: 2,
    trim: true,
    dividerProfile: "simple",
    dividerSegs: 2,
    lift: 25e-4
  },
  LOD2: {
    name: "LOD2",
    glassOuterArc: 2,
    glassInnerArc: 1,
    glassMid: 1,
    glassYMid: false,
    glassBack: false,
    sealOuterArc: 2,
    sealInnerArc: 1,
    sealMid: 0,
    sealYMid: true,
    sealQuads: 1,
    frameArc: 2,
    frameMid: 1,
    frameYMid: true,
    frameQuads: 1,
    trim: false,
    dividerProfile: "box",
    dividerSegs: 2,
    lift: 0.014
  }
};
function arcPts(q, i, n, dir) {
  const { c, r, a0, a1 } = quadCorner(q, i), out2 = [];
  for (let k = 0; k <= n; k++) {
    const f = dir > 0 ? a0 + (a1 - a0) * (k / n) : a1 - (a1 - a0) * (k / n), co = Math.cos(f), sn = Math.sin(f);
    out2.push({ x: c[0] + r * co, y: c[1] + r * sn, nx: -co, ny: -sn });
  }
  return out2;
}
var lerpPts = (a, b, m, nx, ny) => Array.from({ length: m }, (_, k) => {
  const f = (k + 1) / (m + 1);
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, nx, ny };
});
function makeOutline(q, nb, nt, mids, yMid) {
  const [e0x, e0y] = quadEdgeNormal(q, 0), [e1x, e1y] = quadEdgeNormal(q, 1), [e2x, e2y] = quadEdgeNormal(q, 2), [e3x, e3y] = quadEdgeNormal(q, 3);
  const A0 = arcPts(q, 0, nb[0], 1), A1 = arcPts(q, 1, nb[1], 1), A3 = arcPts(q, 3, nt[0], -1), A2 = arcPts(q, 2, nt[1], -1);
  const bottom = [...A0, ...lerpPts(A0[A0.length - 1], A1[0], mids, -e0x, -e0y), ...A1];
  const top = [...A3, ...lerpPts(A3[A3.length - 1], A2[0], mids, -e2x, -e2y), ...A2];
  const mid = (a, b, nx, ny) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, nx, ny });
  return { bottom, top, yMid, midR: mid(bottom[bottom.length - 1], top[top.length - 1], -e1x, -e1y), midL: mid(bottom[0], top[0], -e3x, -e3y) };
}
function paneOutline(s, d, kind) {
  const q = paneQuad(s);
  return kind === "glass" ? makeOutline(q, [d.glassInnerArc, d.glassOuterArc], [d.glassInnerArc, d.glassOuterArc], d.glassMid, d.glassYMid) : makeOutline(q, [d.sealInnerArc, Math.ceil(d.sealOuterArc * 0.6)], [d.sealInnerArc, d.sealOuterArc], d.sealMid, d.sealYMid);
}
function windowOutline(s, d) {
  return makeOutline(windowQuad(s), [Math.ceil(d.frameArc * 0.6), Math.ceil(d.frameArc * 0.6)], [d.frameArc, d.frameArc], d.frameMid, d.frameYMid);
}
function loopOf(o) {
  const L = [...o.bottom];
  if (o.yMid) L.push(o.midR);
  for (let i = o.top.length - 1; i >= 0; i--) L.push(o.top[i]);
  if (o.yMid) L.push(o.midL);
  return L;
}
function mirrorLoop(L, side) {
  if (side === 1) return L;
  return L.map((p) => ({ x: -p.x, y: p.y, nx: -p.nx, ny: p.ny })).reverse();
}
var Buf = class {
  pos = [];
  uv = [];
  idx = [];
  v(x, y, z, u, w) {
    this.pos.push(x, y, z);
    this.uv.push(u, w);
    return this.pos.length / 3 - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  geo() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
};
var uvOf = (s, x, y) => [(x + s.width / 2) / s.width, (y + s.height / 2) / s.height];
function buildGlassPane(s, d, side) {
  const o = paneOutline(s, d, "glass"), b = new Buf(), t2 = s.glassThickness / 2, sx = side;
  const M = o.bottom.length, ym = d.glassYMid;
  const ring = (zo, flip) => {
    const cols = [];
    for (let i = 0; i < M; i++) {
      const col = [];
      const ys = ym ? [o.bottom[i], { x: (o.bottom[i].x + o.top[i].x) / 2, y: (o.bottom[i].y + o.top[i].y) / 2 }, o.top[i]] : [o.bottom[i], o.top[i]];
      for (const p of ys) {
        const x = sx * p.x, [u, w] = uvOf(s, x, p.y);
        col.push(b.v(x, p.y, bow(s, x, p.y) + zo, u, w));
      }
      cols.push(col);
    }
    for (let i = 0; i < M - 1; i++) for (let j = 0; j < cols[i].length - 1; j++) {
      const a = cols[i][j], c = cols[i + 1][j], e = cols[i + 1][j + 1], f = cols[i][j + 1];
      const ccw = sx === 1 !== flip;
      if (ccw) {
        b.tri(a, c, e);
        b.tri(a, e, f);
      } else {
        b.tri(a, e, c);
        b.tri(a, f, e);
      }
    }
  };
  ring(+t2, false);
  if (d.glassBack) ring(-t2, true);
  const L = mirrorLoop(loopOf(o), side);
  const F = [], K2 = [];
  for (const p of L) {
    const x = p.x;
    F.push(b.v(x, p.y, bow(s, x, p.y) + t2, EDGE_UV[0], EDGE_UV[1]));
    K2.push(b.v(x, p.y, bow(s, x, p.y) - t2, EDGE_UV[0], EDGE_UV[1]));
  }
  for (let j = 0; j < L.length; j++) {
    const k = (j + 1) % L.length;
    b.tri(F[j], K2[j], K2[k]);
    b.tri(F[j], K2[k], F[k]);
  }
  const g = b.geo();
  g.userData.outline = L.map((p) => [p.x, p.y]);
  return g;
}
function sweep(s, L, prof, crestV = false) {
  const b = new Buf(), N = L.length, K2 = prof.length - 1;
  let total = 0;
  const cum = [0];
  for (let j = 0; j < N; j++) {
    const q = L[(j + 1) % N];
    total += Math.hypot(q.x - L[j].x, q.y - L[j].y);
    cum.push(total);
  }
  for (let k = 0; k < K2; k++) {
    const ia = [], ib = [];
    for (let j = 0; j < N; j++) {
      const p = L[j];
      for (const [arr, pr] of [[ia, prof[k]], [ib, prof[k + 1]]]) {
        const x = p.x + p.nx * pr.r, y = p.y + p.ny * pr.r;
        arr.push(b.v(p.x + p.nx * pr.r, p.y + p.ny * pr.r, bow(s, x, y) + pr.z, cum[j] / total * 8, crestV ? K2 === 1 || k === 1 ? 0.5 : 0.1 : k / K2));
      }
    }
    for (let j = 0; j < N; j++) {
      const q = (j + 1) % N;
      b.tri(ia[j], ia[q], ib[q]);
      b.tri(ia[j], ib[q], ib[j]);
    }
  }
  const g = b.geo();
  g.userData.outline = L.map((p) => [p.x, p.y]);
  return g;
}
function sealProfile(s, q) {
  const w = s.sealWidth;
  const full = [{ r: 0, z: 42e-4 }, { r: 0.0105, z: 0.015 }, { r: 0.0215, z: 0.014 }, { r: w, z: 4e-3 }];
  if (q === 3) return full;
  if (q === 2) return [full[0], full[1], full[3]];
  return [full[0], full[3]];
}
function frameProfile(s, q) {
  const l = s.frameLip, D = s.frameDepth, o = 0.014;
  const full = [{ r: SLEEVE_RIM, z: -D }, { r: -o, z: -D + 0.034 }, { r: -o, z: 0.012 }, { r: -4e-3, z: 0.0205 }, { r: l, z: 0.0205 }, { r: l, z: 0.0165 }];
  if (q === 3) return full;
  if (q === 2) return [full[0], full[1], full[2], full[4], full[5]];
  return [full[1], full[2], full[4]];
}
function buildSeal(s, d, side) {
  return sweep(s, mirrorLoop(loopOf(paneOutline(s, d, "seal")), side), sealProfile(s, d.sealQuads).map((p) => ({ r: p.r, z: p.z + d.lift })), true);
}
var sleeveShear = (s) => Math.tan(THREE.MathUtils.degToRad(s.tiltDeg));
function buildOuterFrame(s, d) {
  const g = sweep(s, loopOf(windowOutline(s, d)), frameProfile(s, d.frameQuads).map((p) => ({ r: p.r, z: p.z + d.lift * 1.6 })));
  const pos = g.attributes.position, k = d.name === "LOD0" ? sleeveShear(s) : 0;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < 0) pos.setY(i, pos.getY(i) - k * z);
  }
  g.computeVertexNormals();
  return g;
}
function buildInnerTrim(s, d) {
  const prof = [{ r: 0.026, z: -0.016 }, { r: 0, z: -0.016 }];
  const o = makeOutline(windowQuad(s), [3, 3], [4, 4], d.frameMid, d.frameYMid);
  return sweep(s, loopOf(o), prof);
}
function dividerPolygon(s, kind) {
  const a = s.dividerStemHalf, c = s.dividerCapHalf;
  if (kind === "box") return [[-c, 8e-3], [c, 8e-3], [c, 0.0175], [-c, 0.0175]];
  const full = kind === "full";
  return full ? [[-a, -6e-3], [a, -6e-3], [a, 0.0115], [c, 0.012], [c, 0.016], [a - 2e-4, 0.02], [-(a - 2e-4), 0.02], [-c, 0.016], [-c, 0.012], [-a, 0.0115]] : [[-a, -6e-3], [a, -6e-3], [a, 0.0115], [c, 0.0125], [c, 0.0175], [-c, 0.0175], [-c, 0.0125], [-a, 0.0115]];
}
function buildDivider(s, d) {
  const poly = dividerPolygon(s, d.dividerProfile).map(([x, z]) => [x, z + (z > 0 ? d.lift : -d.lift)]), b = new Buf();
  const yd = s.height / 2 - s.frameLip - DIVIDER_END_GAP, S = d.dividerSegs, n = poly.length;
  for (let k = 0; k < n; k++) {
    const p = poly[k], q = poly[(k + 1) % n];
    const va = [], vb = [];
    for (let i = 0; i <= S; i++) {
      const y = -yd + 2 * yd * i / S, z0 = bow(s, 0, y);
      va.push(b.v(p[0], y, z0 + p[1], (p[0] + 0.03) / 0.06, i / S));
      vb.push(b.v(q[0], y, z0 + q[1], (q[0] + 0.03) / 0.06, i / S));
    }
    for (let i = 0; i < S; i++) {
      b.tri(va[i], va[i + 1], vb[i + 1]);
      b.tri(va[i], vb[i + 1], vb[i]);
    }
  }
  const tris = THREE.ShapeUtils.triangulateShape(poly.map((p) => new THREE.Vector2(p[0], p[1])), []);
  for (const [yy, up] of [[-yd, false], [yd, true]]) {
    const z0 = bow(s, 0, yy), base = b.pos.length / 3;
    for (const p of poly) b.v(p[0], yy, z0 + p[1], (p[0] + 0.03) / 0.06, 0.5);
    for (const [i0, i1, i2] of tris) {
      const A = poly[i0], B = poly[i1], C2 = poly[i2];
      const ny = (B[1] - A[1]) * (C2[0] - A[0]) - (B[0] - A[0]) * (C2[1] - A[1]);
      if (ny > 0 === up) b.tri(base + i0, base + i1, base + i2);
      else b.tri(base + i0, base + i2, base + i1);
    }
  }
  return b.geo();
}

// src/textures.ts
import * as THREE2 from "three";

// src/rng.ts
function makeRng(seed) {
  let a = seed >>> 0;
  return () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// src/textures.ts
function canvasOf(w, h) {
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    return c;
  }
  return new OffscreenCanvas(w, h);
}
var ctxOf = (c) => c.getContext("2d");
function mkMap(spec2, W, H) {
  return { px: (x) => (x + spec2.width / 2) / spec2.width * W, py: (y) => H - (y + spec2.height / 2) / spec2.height * H, k: W / spec2.width };
}
function paneClip(ctx, spec2, W, H, inset) {
  const m = mkMap(spec2, W, H), q = quadInset(paneQuad(spec2), inset);
  for (const sd of [1, -1]) {
    const P = q.P.map(([x, y]) => [m.px(sd * x), m.py(y)]), R = q.R.map((r) => r * m.k);
    const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const st = mid(P[3], P[0]);
    ctx.moveTo(st[0], st[1]);
    for (const i of [0, 1, 2, 3]) {
      const n = P[(i + 1) % 4];
      ctx.arcTo(P[i][0], P[i][1], n[0], n[1], R[i]);
    }
    ctx.closePath();
  }
}
function drawScratches(ctx, p, W, H, m, color, amount, pass) {
  const r = makeRng(p.seed ^ 7842321), hh = p.spec.height / 2, ws = W / 512;
  ctx.save();
  ctx.lineCap = "round";
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5 * ws;
  for (let i = 0, n = Math.floor(90 * amount); i < n; i++) {
    const x = r() * W, y = r() * H, a = (r() - 0.5) * 1.1, l = (14 + r() * 60) * ws;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l * 0.7);
    ctx.stroke();
  }
  for (const sx of [0.55, -0.55]) {
    const cx = m.px(sx), cy = m.py(-hh + 0.02);
    for (let k = 0, n = Math.floor(14 * amount); k < n; k++) {
      const R = (0.18 + r() * 0.5) * m.k, a0 = -Math.PI * (0.92 - r() * 0.15), a1 = a0 + Math.PI * (0.2 + r() * 0.35);
      ctx.lineWidth = (pass === 2 ? 5 : 1.8) * ws;
      ctx.globalAlpha = pass === 2 ? 0.5 : 0.65;
      ctx.beginPath();
      ctx.arc(cx, cy, R, a0, a1);
      ctx.stroke();
    }
  }
  ctx.restore();
}
function drawCrack(ctx, rnd, ox, oy, arms, len, w, rings) {
  for (let a = 0; a < arms; a++) {
    let ang = a / arms * Math.PI * 2 + (rnd() - 0.5) * 0.5, x = ox, y = oy;
    const L = len * (0.4 + rnd() * 0.6);
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0, n = 10; s < n; s++) {
      ang += (rnd() - 0.5) * 0.45;
      x += Math.cos(ang) * L / n;
      y += Math.sin(ang) * L / n;
      ctx.lineTo(x, y);
      if (rnd() < 0.18) {
        const bx = x + Math.cos(ang + 0.9) * L * 0.18, by = y + Math.sin(ang + 0.9) * L * 0.18;
        ctx.moveTo(x, y);
        ctx.lineTo(bx, by);
        ctx.moveTo(x, y);
      }
    }
    ctx.stroke();
  }
  for (let r = 1; r <= rings; r++) {
    const R = len * 0.12 * r;
    ctx.lineWidth = w * 0.7;
    ctx.beginPath();
    for (let a = 0; a <= 12; a++) {
      const t = a / 12 * Math.PI * 2, rr = R * (0.85 + rnd() * 0.3);
      const px = ox + Math.cos(t) * rr, py = oy + Math.sin(t) * rr;
      a ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.stroke();
  }
}
function createWindshieldTextures(spec2, quality, seed) {
  const gW = quality === "desktop" ? 512 : 256, gH = gW / 2, dS = quality === "desktop" ? 256 : 128;
  const cMap = canvasOf(gW, gH), cRough = canvasOf(gW, gH), cAlpha = canvasOf(gW, gH), cDetail = canvasOf(dS, dS);
  const mk = (c) => {
    const t = new THREE2.CanvasTexture(c);
    t.colorSpace = THREE2.NoColorSpace;
    t.anisotropy = 4;
    t.generateMipmaps = true;
    t.minFilter = THREE2.LinearMipmapLinearFilter;
    return t;
  };
  const cGlow = canvasOf(8, 64);
  const rubberGlow = mk(cGlow);
  rubberGlow.generateMipmaps = false;
  rubberGlow.minFilter = THREE2.LinearFilter;
  rubberGlow.colorSpace = THREE2.SRGBColorSpace;
  {
    const g = ctxOf(cGlow);
    g.fillStyle = "#000";
    g.fillRect(0, 0, 8, 64);
    const gr = g.createLinearGradient(0, 0, 0, 64);
    gr.addColorStop(0.2, "#000");
    gr.addColorStop(0.5, "#fff");
    gr.addColorStop(0.8, "#000");
    g.fillStyle = gr;
    g.fillRect(0, 0, 8, 64);
    rubberGlow.needsUpdate = true;
  }
  const glassMap = mk(cMap), glassRough = mk(cRough), glassAlpha = mk(cAlpha), detailMap = mk(cDetail);
  glassMap.colorSpace = THREE2.SRGBColorSpace;
  detailMap.wrapS = detailMap.wrapT = THREE2.RepeatWrapping;
  detailMap.colorSpace = THREE2.SRGBColorSpace;
  const size = { glass: [gW, gH], detail: dS };
  function repaint2(p) {
    const W = cMap.width, H = cMap.height, m = mkMap(p.spec, W, H);
    const rnd = makeRng(p.seed ^ 2654435769), rnd2 = makeRng(p.seed ^ 1374496523);
    const dirt = Math.min(1, Math.max(p.dirt, p.state === "Dirty" ? 0.7 : 0));
    const hw = p.spec.width / 2, hh = p.spec.height / 2;
    const frit = p.spec.fritWidth;
    const [dox, doy] = [m.px(p.damageOrigin[0]), m.py(p.damageOrigin[1])];
    const scratched = p.state !== "Clean" && p.state !== "Dirty";
    const cracked = p.state === "Cracked" || p.state === "Broken";
    const c1 = ctxOf(cMap);
    c1.setTransform(1, 0, 0, 1, 0, 0);
    c1.globalCompositeOperation = "source-over";
    c1.fillStyle = "#ffffff";
    c1.fillRect(0, 0, W, H);
    if (dirt > 1e-3) {
      const dc = canvasOf(W, H), d = ctxOf(dc);
      d.fillStyle = `rgba(150,140,125,${0.06 + 0.2 * dirt})`;
      d.fillRect(0, 0, W, H);
      const gr = d.createLinearGradient(0, H, 0, 0);
      gr.addColorStop(0, `rgba(96,82,60,${0.55 * dirt})`);
      gr.addColorStop(0.35, "rgba(96,82,60,0)");
      d.fillStyle = gr;
      d.fillRect(0, 0, W, H);
      for (let i = 0, n = Math.floor(140 * dirt); i < n; i++) {
        const x = rnd() * W, y = rnd() * H, r = (2 + rnd() * 9) * (W / 512);
        d.fillStyle = `rgba(104,92,70,${0.05 + 0.12 * rnd() * dirt})`;
        d.beginPath();
        d.arc(x, y, r, 0, 7);
        d.fill();
      }
      d.globalCompositeOperation = "source-over";
      d.lineWidth = 0.09 * m.k;
      d.strokeStyle = `rgba(80,68,50,${0.45 * dirt})`;
      d.beginPath();
      paneClip(d, p.spec, W, H, 0);
      d.stroke();
      for (let i = 0, n = Math.floor(26 * dirt); i < n; i++) {
        const x = rnd() * W, y = rnd() * H * 0.6, l = (10 + rnd() * 50) * (H / 256);
        d.strokeStyle = `rgba(150,140,120,${0.12 * dirt})`;
        d.lineWidth = 1;
        d.beginPath();
        d.moveTo(x, y);
        d.lineTo(x + (rnd() - 0.5) * 3, y + l);
        d.stroke();
      }
      d.globalCompositeOperation = "destination-out";
      d.fillStyle = "rgba(0,0,0,0.30)";
      for (const sx of [0.55, -0.55]) {
        const cx = m.px(sx), cy = m.py(-hh + 0.02), R = 0.62 * m.k;
        d.beginPath();
        d.moveTo(cx, cy);
        d.arc(cx, cy, R, -Math.PI * (sx > 0 ? 0.95 : 0.55), -Math.PI * (sx > 0 ? 0.45 : 0.05));
        d.closePath();
        d.fill();
      }
      c1.drawImage(dc, 0, 0);
    }
    if (scratched) drawScratches(c1, p, W, H, m, "rgba(60,64,66,0.6)", p.state === "Scratched" ? 1 : 0.4, 1);
    if (cracked) {
      c1.strokeStyle = "rgba(40,46,52,0.85)";
      drawCrack(c1, rnd2, dox, doy, p.state === "Broken" ? 16 : 9, 0.55 * m.k, 1 + W / 512, p.state === "Broken" ? 4 : 2);
    }
    c1.fillStyle = "#f2fafe";
    c1.fillRect(0, 0, 12 * (W / 512), 12 * (W / 512));
    c1.globalAlpha = 1;
    glassMap.needsUpdate = true;
    const c2 = ctxOf(cRough);
    const base = p.quality === "desktop" ? 0.18 : 0.3;
    c2.fillStyle = grey(base + 0.6 * 0.4 * dirt);
    c2.fillRect(0, 0, W, H);
    const edgePatchRough = () => {
      c2.fillStyle = grey(0.8);
      c2.fillRect(0, 0, 12 * (W / 512), 12 * (W / 512));
    };
    if (dirt > 1e-3) for (let i = 0, n = Math.floor(80 * dirt); i < n; i++) {
      c2.fillStyle = `rgba(255,255,255,${0.06 * dirt})`;
      c2.beginPath();
      c2.arc(rnd() * W, rnd() * H, 3 + rnd() * 10, 0, 7);
      c2.fill();
    }
    if (scratched) drawScratches(c2, p, W, H, m, "rgba(255,255,255,0.85)", p.state === "Scratched" ? 1 : 0.4, 2);
    if (cracked) {
      c2.strokeStyle = "rgba(255,255,255,0.9)";
      drawCrack(c2, makeRng(p.seed ^ 1374496523), dox, doy, p.state === "Broken" ? 16 : 9, 0.55 * m.k, 2 + W / 512, p.state === "Broken" ? 4 : 2);
    }
    edgePatchRough();
    glassRough.needsUpdate = true;
    const c3 = ctxOf(cAlpha);
    c3.fillStyle = "#00ffff";
    c3.fillRect(0, 0, W, H);
    if (p.state === "Broken") {
      c3.fillStyle = "#000";
      const r4 = makeRng(p.seed ^ 195936478);
      for (let s = 0; s < 7; s++) {
        const a0 = r4() * Math.PI * 2, rr = (0.05 + r4() * 0.16) * m.k, cx = dox + Math.cos(a0) * rr * 0.9, cy = doy + Math.sin(a0) * rr * 0.9;
        c3.beginPath();
        const n = 5 + Math.floor(r4() * 3);
        for (let i = 0; i < n; i++) {
          const t = i / n * Math.PI * 2 + a0, r = rr * (0.45 + r4() * 0.6);
          const x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r;
          i ? c3.lineTo(x, y) : c3.moveTo(x, y);
        }
        c3.closePath();
        c3.fill();
      }
    }
    c3.fillStyle = "#00ffff";
    c3.fillRect(0, 0, 12 * (W / 512), 12 * (W / 512));
    glassAlpha.needsUpdate = true;
    const c4 = ctxOf(cDetail), D = cDetail.width, r5 = makeRng(p.seed ^ 13859345);
    c4.fillStyle = grey(0.96 - 0.12 * dirt);
    c4.fillRect(0, 0, D, D);
    for (let i = 0, n = 500; i < n; i++) {
      const v = 0.82 + r5() * 0.16;
      c4.fillStyle = grey(v);
      c4.globalAlpha = 0.35;
      c4.fillRect(r5() * D, r5() * D, 1 + r5() * 3, 1 + r5() * 3);
    }
    c4.globalAlpha = 1;
    c4.fillStyle = "rgba(255,255,255,0.18)";
    c4.fillRect(0, 0, D, 3);
    c4.fillRect(0, D - 3, D, 3);
    for (let i = 0, n = 60 + Math.floor(100 * dirt); i < n; i++) {
      c4.fillStyle = `rgba(120,108,88,${0.05 + 0.08 * dirt})`;
      c4.beginPath();
      c4.arc(r5() * D, r5() * D, 2 + r5() * 8, 0, 7);
      c4.fill();
    }
    detailMap.needsUpdate = true;
  }
  function resize(q) {
    const w = q === "desktop" ? 512 : 256, d = q === "desktop" ? 256 : 128;
    for (const c of [cMap, cRough, cAlpha]) {
      c.width = w;
      c.height = w / 2;
    }
    cDetail.width = cDetail.height = d;
    size.glass = [w, w / 2];
    size.detail = d;
    for (const t of [glassMap, glassRough, glassAlpha, detailMap]) t.dispose();
  }
  return {
    glassMap,
    glassRough,
    glassAlpha,
    detailMap,
    rubberGlow,
    size,
    repaint: repaint2,
    resize,
    dispose() {
      for (const t of [glassMap, glassRough, glassAlpha, detailMap, rubberGlow]) t.dispose();
    }
  };
}
var grey = (v) => {
  const c = Math.round(Math.min(1, Math.max(0, v)) * 255);
  return `rgb(${c},${c},${c})`;
};

// src/materials.ts
import * as THREE3 from "three";
var COLORS = { glass: 10467529, rubber: 3685177, metal: 10856352, trim: 3619384, body: 14931641 };
function fritGlsl(s) {
  const f = (n) => n.toFixed(6), q = paneQuad(s);
  const E = [0, 1, 2, 3].map((i) => quadEdgeNormal(q, i)), C2 = [0, 1, 2, 3].map((i) => quadCorner(q, i));
  const v2 = (a) => `vec2( ${f(a[0])}, ${f(a[1])} )`;
  const edges = E.map((n, i) => `d = max( d, dot( p - ${v2(q.P[i])}, ${v2(n)} ) );`).join("\n    ");
  const corners = C2.map((c, i) => `{ vec2 w = p - ${v2(c.c)}; if ( dot( w, ${v2(E[(i + 3) % 4])} ) >= 0.0 && dot( w, ${v2(E[i])} ) >= 0.0 ) return length( w ) - ${f(c.r)}; }`).join("\n    ");
  return `
  float wsSdQuad( vec2 p ) {
    ${corners}
    float d = -1e9;
    ${edges}
    return d;
  }
  float wsFritMask( vec2 uv ) {
    vec2 p = vec2( ( uv.x - 0.5 ) * ${f(s.width)}, ( uv.y - 0.5 ) * ${f(s.height)} );
    float inside = -wsSdQuad( vec2( abs( p.x ), p.y ) );
    return 1.0 - smoothstep( ${f(s.fritWidth)}, ${f(s.fritWidth + 0.014)}, inside );
  }`;
}
var EDGE_TEST = "( vMapUv.x < 0.03 && vMapUv.y > 0.96 )";
function patchCommon(sh, s) {
  sh.fragmentShader = sh.fragmentShader.replace("void main() {", `${fritGlsl(s)}
void main() {`).replace("#include <map_fragment>", `#include <map_fragment>
      float wsEdge = ${EDGE_TEST} ? 1.0 : 0.0;
      float wsF = wsEdge > 0.5 ? 0.0 : wsFritMask( vMapUv );
      diffuseColor.rgb *= ( 1.0 - wsF );`);
}
function patchMobile(m, spec2) {
  m.onBeforeCompile = (sh) => {
    patchCommon(sh, spec2);
    sh.fragmentShader = sh.fragmentShader.replace("#include <alphamap_fragment>", `
        vec4 wsAm = texture2D( alphaMap, vAlphaMapUv );
        float wsHole = wsAm.g;
        float wsFrit = max( wsF, wsEdge * 0.6 );
        diffuseColor.a = mix( diffuseColor.a * wsHole, 1.0, wsFrit * wsHole );`).replace("#include <opaque_fragment>", `
        float wsFres = pow( 1.0 - clamp( abs( dot( normalize( normal ), normalize( vViewPosition ) ) ), 0.0, 1.0 ), 3.0 );
        diffuseColor.a = clamp( diffuseColor.a + wsFres * 0.55 * wsHole * ( 1.0 - wsFrit ), 0.0, 1.0 );
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "ws-mobile-glass-v1";
}
var defined = (o) => {
  for (const k of Object.keys(o)) if (o[k] === void 0) delete o[k];
  return o;
};
function createWindshieldMaterials(tex, spec2) {
  const glassDesktop = new THREE3.MeshPhysicalMaterial(defined({
    name: "WindshieldGlass_Desktop",
    color: COLORS.glass,
    metalness: 0,
    roughness: 0.34,
    roughnessMap: tex?.glassRough,
    map: tex?.glassMap,
    alphaMap: tex?.glassAlpha,
    alphaTest: 0.5,
    transmission: 0.94,
    ior: 1.5,
    thickness: 7e-3,
    attenuationColor: new THREE3.Color(14674672),
    attenuationDistance: 0.8,
    specularIntensity: 1,
    envMapIntensity: 1.25,
    clearcoat: 0,
    side: THREE3.FrontSide
  }));
  const glassMobile = new THREE3.MeshStandardMaterial(defined({
    name: "WindshieldGlass_Mobile",
    color: COLORS.glass,
    metalness: 0,
    roughness: 0.5,
    roughnessMap: tex?.glassRough,
    map: tex?.glassMap,
    alphaMap: tex?.glassAlpha,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    envMapIntensity: 1.6,
    side: THREE3.FrontSide
  }));
  patchMobile(glassMobile, spec2);
  glassDesktop.onBeforeCompile = (sh) => patchCommon(sh, spec2);
  glassDesktop.customProgramCacheKey = () => "ws-desktop-glass-v1";
  const rubber = new THREE3.MeshStandardMaterial(defined({ name: "WindshieldRubber", color: COLORS.rubber, roughness: 0.78, metalness: 0, map: tex?.detailMap, envMapIntensity: 0.5 }));
  const metal = new THREE3.MeshStandardMaterial(defined({ name: "WindshieldMetalPaint", color: COLORS.metal, roughness: 0.55, metalness: 0.45, map: tex?.detailMap, envMapIntensity: 0.9 }));
  const trim = new THREE3.MeshStandardMaterial(defined({ name: "WindshieldInnerTrim", color: COLORS.trim, roughness: 0.75, metalness: 0.05, map: tex?.detailMap }));
  glassDesktop.userData.assetOwned = glassMobile.userData.assetOwned = rubber.userData.assetOwned = metal.userData.assetOwned = trim.userData.assetOwned = true;
  return {
    glassDesktop,
    glassMobile,
    rubber,
    metal,
    trim,
    glassFor: (q) => q === "desktop" ? glassDesktop : glassMobile,
    dispose() {
      for (const m of [glassDesktop, glassMobile, rubber, metal, trim]) m.dispose();
    }
  };
}

// src/mounts.ts
import * as THREE4 from "three";
var ASSET = "ASSET_002";
function anchorTable(s) {
  const hw = s.width / 2, hh = s.height / 2, nz = [0, 0, 1];
  const mk = (name, p, orient, env, owned, q) => ({
    id: `${owned ? ASSET : "ASSET_001"}:${name}`,
    name,
    asset: owned ? "ASSET_002" : "ASSET_001",
    provisional: !owned,
    readOnlyReference: !owned,
    position: p,
    quaternion: q ?? [0, 0, 0, 1],
    scale: [1, 1, 1],
    orientation: orient,
    envelope: { shape: "box", size: env }
  });
  const cx = (hw + s.dividerGap / 2) / 2;
  const b = (x, y) => bow(s, x, y);
  return [
    mk("WindshieldGlassMount_L", [cx, 0, b(cx, 0)], nz, [hw - s.dividerGap / 2, s.height, 0.02], true),
    mk("WindshieldGlassMount_R", [-cx, 0, b(-cx, 0)], nz, [hw - s.dividerGap / 2, s.height, 0.02], true),
    mk("WindshieldCenterDividerMount", [0, 0, b(0, 0)], [0, 1, 0], [0.05, s.height, 0.03], true),
    mk("WindshieldSealMount_L", [cx, hh, b(cx, hh)], [0, -1, 0], [hw - s.dividerGap / 2, 0.04, 0.03], true),
    mk("WindshieldSealMount_R", [-cx, hh, b(-cx, hh)], [0, -1, 0], [hw - s.dividerGap / 2, 0.04, 0.03], true),
    mk("WindshieldDamageOrigin", [0.62, 0.08, b(0.62, 0.08)], nz, [0.2, 0.2, 0.05], true),
    mk("WindshieldCleaningOrigin", [0, -hh + 0.04, b(0, -hh + 0.04)], [0, 1, 0], [0.3, 0.1, 0.05], true),
    // --- read-only provisional references from ASSET_001 (interface placeholders) ---
    mk("WindshieldMount", [0, 0, 0], nz, [s.width + 0.05, s.height + 0.05, 0.1], false),
    mk("WiperMount_L", [0.55, -hh + 0.02, b(0.55, -hh + 0.02) + 0.02], [0, 1, 0], [0.08, 0.08, 0.08], false),
    mk("WiperMount_R", [-0.55, -hh + 0.02, b(-0.55, -hh + 0.02) + 0.02], [0, 1, 0], [0.08, 0.08, 0.08], false),
    mk("MirrorMount_L", [hw + 0.05, 0.1, 0.03], [1, 0, 0], [0.12, 0.12, 0.12], false),
    mk("MirrorMount_R", [-hw - 0.05, 0.1, 0.03], [-1, 0, 0], [0.12, 0.12, 0.12], false)
  ];
}
function createWindshieldMountPoints(s) {
  const g = new THREE4.Group();
  g.name = "MountPoints";
  for (const a of anchorTable(s)) {
    const o = new THREE4.Object3D();
    o.name = a.name;
    o.position.fromArray(a.position);
    o.quaternion.fromArray(a.quaternion);
    o.scale.fromArray(a.scale);
    o.userData = { ...a };
    g.add(o);
  }
  return g;
}

// src/hash.ts
var K = new Uint32Array([1116352408, 1899447441, 3049323471, 3921009573, 961987163, 1508970993, 2453635748, 2870763221, 3624381080, 310598401, 607225278, 1426881987, 1925078388, 2162078206, 2614888103, 3248222580, 3835390401, 4022224774, 264347078, 604807628, 770255983, 1249150122, 1555081692, 1996064986, 2554220882, 2821834349, 2952996808, 3210313671, 3336571891, 3584528711, 113926993, 338241895, 666307205, 773529912, 1294757372, 1396182291, 1695183700, 1986661051, 2177026350, 2456956037, 2730485921, 2820302411, 3259730800, 3345764771, 3516065817, 3600352804, 4094571909, 275423344, 430227734, 506948616, 659060556, 883997877, 958139571, 1322822218, 1537002063, 1747873779, 1955562222, 2024104815, 2227730452, 2361852424, 2428436474, 2756734187, 3204031479, 3329325298]);

// src/validate.ts
import * as THREE5 from "three";

// src/env.ts
import * as THREE6 from "three";

// src/index.ts
var ASSET_ID = "ASSET_002";
var LOD_DISTANCES = [0, 18, 45];
var getState = (root2) => {
  const s = root2.userData.windshield;
  if (!s) throw new Error("not a MegaRV_Windshield_Root");
  return s;
};
function createWindshieldGeometry(spec2, lod = "LOD0") {
  const d = DETAIL[lod];
  return { glassL: buildGlassPane(spec2, d, 1), glassR: buildGlassPane(spec2, d, -1) };
}
function createWindshieldSeals(spec2, lod = "LOD0") {
  const d = DETAIL[lod];
  return { sealL: buildSeal(spec2, d, 1), sealR: buildSeal(spec2, d, -1) };
}
function createWindshieldFrames(spec2, lod = "LOD0") {
  const d = DETAIL[lod];
  return { outerFrame: buildOuterFrame(spec2, d), innerFrame: d.trim ? buildInnerTrim(spec2, d) : null, divider: buildDivider(spec2, d) };
}
function nameFor(base, lod) {
  return lod === "LOD0" ? base : `${base}_${lod}`;
}
function buildLevel(spec2, lod, m, quality, geos) {
  const G = createWindshieldGeometry(spec2, lod), S = createWindshieldSeals(spec2, lod), F = createWindshieldFrames(spec2, lod);
  const mesh = (name, g, mat, ro) => {
    geos.push(g);
    const o = new THREE7.Mesh(g, mat);
    o.name = nameFor(name, lod);
    o.renderOrder = ro;
    o.castShadow = false;
    o.receiveShadow = false;
    o.userData.lod = lod;
    return o;
  };
  const glass = m.glassFor(quality);
  return {
    glass: [mesh("WindshieldGlass_L", G.glassL, glass, 3), mesh("WindshieldGlass_R", G.glassR, glass, 3)],
    seals: [mesh("WindshieldRubberSeal_L", S.sealL, m.rubber, 1), mesh("WindshieldRubberSeal_R", S.sealR, m.rubber, 1)],
    frames: [mesh("WindshieldOuterFrame", F.outerFrame, m.metal, 1), ...F.innerFrame ? [mesh("WindshieldInnerFrame", F.innerFrame, m.trim, 1)] : [], mesh("WindshieldCenterDivider", F.divider, m.metal, 1)]
  };
}
function createWindshieldLOD(spec2, m, quality, geos, meshes, level0) {
  const lod = new THREE7.LOD();
  lod.name = "LOD";
  const g0 = new THREE7.Group();
  g0.name = "LOD0";
  lod.addLevel(g0, LOD_DISTANCES[0]);
  for (const [i, ln] of ["LOD1", "LOD2"].entries()) {
    const grp = new THREE7.Group();
    grp.name = ln;
    const L = buildLevel(spec2, ln, m, quality, geos);
    for (const x of [...L.glass, ...L.seals, ...L.frames]) {
      grp.add(x);
      meshes[ln].push(x);
    }
    lod.addLevel(grp, LOD_DISTANCES[i + 1]);
  }
  const orig = lod.update.bind(lod);
  lod.update = (cam) => {
    orig(cam);
    level0.forEach((o) => o.visible = lod.getCurrentLevel() === 0);
  };
  return lod;
}
function createMegaRVWindshield(opts = {}) {
  const spec2 = opts.spec ?? DEFAULT_OPENING, seed = opts.seed ?? 1337, quality = opts.quality ?? "desktop";
  const useTex = opts.textures ?? typeof document !== "undefined";
  const textures = useTex ? createWindshieldTextures(spec2, quality, seed) : null;
  const materials = createWindshieldMaterials(textures, spec2);
  const geometries = [];
  const root2 = new THREE7.Group();
  root2.name = "MegaRV_Windshield_Root";
  const glass = new THREE7.Group();
  glass.name = "Glass";
  const seals = new THREE7.Group();
  seals.name = "Seals";
  const frames = new THREE7.Group();
  frames.name = "Frames";
  const meshes = { LOD0: [], LOD1: [], LOD2: [] };
  const L02 = buildLevel(spec2, "LOD0", materials, quality, geometries);
  L02.glass.forEach((x) => glass.add(x));
  L02.seals.forEach((x) => seals.add(x));
  L02.frames.forEach((x) => frames.add(x));
  meshes.LOD0.push(...L02.glass, ...L02.seals, ...L02.frames);
  const details = new THREE7.Group();
  details.name = "SurfaceDetails";
  const mounts = createWindshieldMountPoints(spec2);
  const colliders = new THREE7.Group();
  colliders.name = "ColliderProxies";
  const cg = new THREE7.BoxGeometry(spec2.width, spec2.height, 0.03);
  geometries.push(cg);
  const cm = new THREE7.MeshBasicMaterial({ name: "WindshieldColliderDebug", color: 3407718, wireframe: true, visible: true });
  cm.userData.assetOwned = true;
  const col = new THREE7.Mesh(cg, cm);
  col.name = "WindshieldColliderProxy";
  col.position.z = 0.012;
  col.visible = false;
  col.userData = { collider: "thin-box-convex", kind: "static-sensor" };
  colliders.add(col);
  const debug = new THREE7.Group();
  debug.name = "DebugHelpers";
  debug.visible = false;
  const lp = loopOf(windowOutline(spec2, DETAIL.LOD0)).map((p) => new THREE7.Vector3(p.x, p.y, 0.025));
  const lg = new THREE7.BufferGeometry().setFromPoints(lp);
  geometries.push(lg);
  const lm = new THREE7.LineBasicMaterial({ name: "WindshieldDebugLine", color: 16711850 });
  lm.userData.assetOwned = true;
  const outline = new THREE7.LineLoop(lg, lm);
  outline.name = "WindshieldDebugOutline";
  debug.add(outline);
  const lod = createWindshieldLOD(spec2, materials, quality, geometries, meshes, [glass, seals, frames]);
  root2.add(glass, seals, frames, details, mounts, colliders, debug, lod);
  const state = { spec: spec2, seed, quality, dirt: 0, damage: "Clean", textures, materials, geometries, meshes, disposed: false, applyTilt: opts.applyTilt ?? true };
  root2.userData.windshield = state;
  root2.userData.assetId = ASSET_ID;
  if (state.applyTilt) root2.rotation.x = -THREE7.MathUtils.degToRad(spec2.tiltDeg);
  details.userData = { note: "procedural dirt/scratch/crack textures live on the shared glass + detail materials", controller: "setWindshieldDirtLevel / setWindshieldDamageState" };
  repaint(root2);
  return root2;
}
function repaint(root2) {
  const s = getState(root2);
  if (!s.textures) return;
  const a = anchorTable(s.spec).find((x) => x.name === "WindshieldDamageOrigin");
  s.textures.repaint({ state: s.damage, dirt: s.dirt, quality: s.quality, seed: s.seed, spec: s.spec, damageOrigin: [a.position[0], a.position[1]] });
}

// tools/sil_tris_src.ts
var spec = { ...DEFAULT_OPENING, ...JSON.parse(process.env.SPEC ?? "{}") };
var C = new THREE8.Vector3(0, 2, 0);
var cams = JSON.parse(process.env.CAMS);
var root = createMegaRVWindshield({ seed: 1337, textures: false, spec });
root.position.copy(C);
root.updateMatrixWorld(true);
var L0 = root.userData.windshield.meshes.LOD0;
var out = {};
for (const [k, [x, y, z, fov]] of Object.entries(cams)) {
  const cam = new THREE8.PerspectiveCamera(fov, 16 / 9, 0.02, 800);
  cam.position.set(C.x + x, C.y + y, C.z + z);
  cam.up.set(0, 1, 0);
  cam.lookAt(C);
  cam.updateMatrixWorld(true);
  cam.updateProjectionMatrix();
  const polys = [];
  for (const m of L0) {
    if (m.name.includes("InnerFrame")) continue;
    const p = m.geometry.attributes.position, ix = m.geometry.index.array;
    const P = (i) => new THREE8.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).project(cam);
    for (let t = 0; t < ix.length; t += 3) {
      const a = P(ix[t]), b = P(ix[t + 1]), c = P(ix[t + 2]);
      polys.push([a.x, a.y, b.x, b.y, c.x, c.y]);
    }
  }
  out[k] = polys;
}
console.log(JSON.stringify(out));
