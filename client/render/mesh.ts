/**
 * 網格建構器：產生交錯頂點資料，每個頂點帶「節點編號」，整個模型一次 draw call（D-002）。
 *
 * 頂點格式（24 bytes）：
 *   0  f32×3 位置
 *   12 i8×3  法線（正規化）  15 u8 節點編號
 *   16 u8×3  顏色            19 u8 自發光 (0..255)
 *   20 i8×3  平滑法線（描邊用） 23 保留
 */
export const VERTEX_BYTES = 24;

export interface MeshData {
  data: ArrayBuffer;
  count: number;
  /** 包圍球（模型本地座標） */
  center: [number, number, number];
  radius: number;
}

type Affine = Float64Array; // 3×4，列優先：[r00 r10 r20 r01 r11 r21 r02 r12 r22 tx ty tz]

function aff(): Affine {
  const a = new Float64Array(12);
  a[0] = a[4] = a[8] = 1;
  return a;
}
function affMul(a: Affine, b: Affine): Affine {
  const o = new Float64Array(12);
  for (let c = 0; c < 3; c++) {
    for (let r = 0; r < 3; r++) {
      o[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
    }
  }
  for (let r = 0; r < 3; r++) o[9 + r] = a[r] * b[9] + a[3 + r] * b[10] + a[6 + r] * b[11] + a[9 + r];
  return o;
}

export type RGB = [number, number, number];

export function hex(h: string): RGB {
  const v = parseInt(h.replace('#', ''), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export class MeshBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private col: number[] = [];
  private nodes: number[] = [];
  private stack: Affine[] = [];
  private m: Affine = aff();
  node = 0;
  color: RGB = [255, 255, 255];
  emissive = 0;

  setColor(c: RGB | string, emissive = 0): this {
    this.color = typeof c === 'string' ? hex(c) : c;
    this.emissive = emissive;
    return this;
  }

  push(): this { this.stack.push(this.m); return this; }
  pop(): this { this.m = this.stack.pop() ?? aff(); return this; }
  reset(): this { this.m = aff(); this.stack.length = 0; return this; }

  translate(x: number, y: number, z: number): this {
    const t = aff(); t[9] = x; t[10] = y; t[11] = z;
    this.m = affMul(this.m, t);
    return this;
  }
  rotateX(a: number): this {
    const t = aff(); const c = Math.cos(a), s = Math.sin(a);
    t[4] = c; t[5] = s; t[7] = -s; t[8] = c;
    this.m = affMul(this.m, t);
    return this;
  }
  rotateY(a: number): this {
    const t = aff(); const c = Math.cos(a), s = Math.sin(a);
    t[0] = c; t[2] = -s; t[6] = s; t[8] = c;
    this.m = affMul(this.m, t);
    return this;
  }
  rotateZ(a: number): this {
    const t = aff(); const c = Math.cos(a), s = Math.sin(a);
    t[0] = c; t[1] = s; t[3] = -s; t[4] = c;
    this.m = affMul(this.m, t);
    return this;
  }
  scale(x: number, y: number, z: number): this {
    const t = aff(); t[0] = x; t[4] = y; t[8] = z;
    this.m = affMul(this.m, t);
    return this;
  }

  private tp(x: number, y: number, z: number): [number, number, number] {
    const m = this.m;
    return [m[0] * x + m[3] * y + m[6] * z + m[9], m[1] * x + m[4] * y + m[7] * z + m[10], m[2] * x + m[5] * y + m[8] * z + m[11]];
  }
  private tn(x: number, y: number, z: number): [number, number, number] {
    // 法線用反轉置；本專案只有正交縮放，用縮放倒數近似
    const m = this.m;
    const sx = Math.hypot(m[0], m[1], m[2]) || 1, sy = Math.hypot(m[3], m[4], m[5]) || 1, sz = Math.hypot(m[6], m[7], m[8]) || 1;
    const lx = x / (sx * sx), ly = y / (sy * sy), lz = z / (sz * sz);
    const nx = m[0] * lx + m[3] * ly + m[6] * lz;
    const ny = m[1] * lx + m[4] * ly + m[7] * lz;
    const nz = m[2] * lx + m[5] * ly + m[8] * lz;
    const l = Math.hypot(nx, ny, nz) || 1;
    return [nx / l, ny / l, nz / l];
  }

  private vtx(p: [number, number, number], n: [number, number, number]): void {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(this.color[0], this.color[1], this.color[2], this.emissive);
    this.nodes.push(this.node);
  }

  /** 平面三角形（逆時針為正面），法線自動計算 */
  tri(a: number[], b: number[], c: number[]): this {
    const pa = this.tp(a[0], a[1], a[2]), pb = this.tp(b[0], b[1], b[2]), pc = this.tp(c[0], c[1], c[2]);
    const ux = pb[0] - pa[0], uy = pb[1] - pa[1], uz = pb[2] - pa[2];
    const vx = pc[0] - pa[0], vy = pc[1] - pa[1], vz = pc[2] - pa[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) return this;
    nx /= l; ny /= l; nz /= l;
    const n: [number, number, number] = [nx, ny, nz];
    this.vtx(pa, n); this.vtx(pb, n); this.vtx(pc, n);
    return this;
  }

  /** 帶自訂（本地）法線的三角形，用於平滑表面 */
  triN(a: number[], b: number[], c: number[], na: number[], nb: number[], nc: number[]): this {
    this.vtx(this.tp(a[0], a[1], a[2]), this.tn(na[0], na[1], na[2]));
    this.vtx(this.tp(b[0], b[1], b[2]), this.tn(nb[0], nb[1], nb[2]));
    this.vtx(this.tp(c[0], c[1], c[2]), this.tn(nc[0], nc[1], nc[2]));
    return this;
  }

  quad(a: number[], b: number[], c: number[], d: number[]): this {
    return this.tri(a, b, c).tri(a, c, d);
  }

  /** 以 (cx, cy, cz) 為中心的方塊 */
  box(w: number, h: number, d: number, cx = 0, cy = 0, cz = 0): this {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    return this.boxMinMax(x0, y0, z0, x1, y1, z1);
  }

  boxMinMax(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, skip: { top?: boolean; bottom?: boolean } = {}): this {
    // +Z
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
    // -Z
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
    // +X
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
    // -X
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
    if (!skip.top) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
    if (!skip.bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);
    return this;
  }

  /** 斜角方塊（邊角切掉 b），讓卡通車體不那麼方 */
  bevelBox(w: number, h: number, d: number, b: number, cx = 0, cy = 0, cz = 0): this {
    const hx = w / 2, hy = h / 2, hz = d / 2;
    // 以八邊形截面沿 Z 拉伸，並把兩端面縮小 b 形成斜面
    const prof = (inset: number): number[][] => [
      [-hx + b - inset * 0, -hy], [hx - b, -hy], [hx, -hy + b], [hx, hy - b], [hx - b, hy], [-hx + b, hy], [-hx, hy - b], [-hx, -hy + b],
    ].map(([x, y]) => [x * (1 - inset), y * (1 - inset)]);
    const front = prof(0), back = prof(0);
    const capF = prof(b / Math.max(hx, hy));
    this.push().translate(cx, cy, cz);
    const zf = hz - b, zb = -hz + b;
    const n = front.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // 側面
      this.quad([back[i][0], back[i][1], zb], [back[j][0], back[j][1], zb], [front[j][0], front[j][1], zf], [front[i][0], front[i][1], zf]);
      // 前斜面
      this.quad([front[i][0], front[i][1], zf], [front[j][0], front[j][1], zf], [capF[j][0], capF[j][1], hz], [capF[i][0], capF[i][1], hz]);
      // 後斜面
      this.quad([capF[i][0], capF[i][1], -hz], [capF[j][0], capF[j][1], -hz], [back[j][0], back[j][1], zb], [back[i][0], back[i][1], zb]);
    }
    // 端面
    for (let i = 1; i < n - 1; i++) {
      this.tri([capF[0][0], capF[0][1], hz], [capF[i][0], capF[i][1], hz], [capF[i + 1][0], capF[i + 1][1], hz]);
      this.tri([capF[0][0], capF[0][1], -hz], [capF[i + 1][0], capF[i + 1][1], -hz], [capF[i][0], capF[i][1], -hz]);
    }
    this.pop();
    return this;
  }

  /** 沿 Y 軸的圓柱（底面在 y = 0，頂面在 y = h）。smooth = 側面平滑法線 */
  cylinder(r0: number, r1: number, h: number, seg: number, opts: { smooth?: boolean; capTop?: boolean; capBottom?: boolean } = {}): this {
    const smooth = opts.smooth ?? true;
    const capTop = opts.capTop ?? true, capBottom = opts.capBottom ?? true;
    const slope = (r0 - r1) / h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const p00 = [c0 * r0, 0, s0 * r0], p01 = [c1 * r0, 0, s1 * r0], p10 = [c0 * r1, h, s0 * r1], p11 = [c1 * r1, h, s1 * r1];
      if (smooth) {
        const n0 = [c0, slope, s0], n1 = [c1, slope, s1];
        this.triN(p00, p11, p01, n0, n1, n1);
        this.triN(p00, p10, p11, n0, n0, n1);
      } else {
        this.tri(p00, p11, p01).tri(p00, p10, p11);
      }
      if (capTop && r1 > 0) this.tri([0, h, 0], p11, p10);
      if (capBottom && r0 > 0) this.tri([0, 0, 0], p00, p01);
    }
    return this;
  }

  /** 低多邊形球（經緯度） */
  sphere(r: number, lat = 8, lon = 12, smooth = true): this {
    for (let i = 0; i < lat; i++) {
      const t0 = (i / lat) * Math.PI, t1 = ((i + 1) / lat) * Math.PI;
      for (let j = 0; j < lon; j++) {
        const p0 = (j / lon) * Math.PI * 2, p1 = ((j + 1) / lon) * Math.PI * 2;
        const v = (t: number, p: number) => [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)];
        const a = v(t0, p0), b = v(t0, p1), c = v(t1, p1), d = v(t1, p0);
        const s = (q: number[]) => [q[0] * r, q[1] * r, q[2] * r];
        if (smooth) {
          if (i > 0) this.triN(s(a), s(b), s(c), a, b, c);
          if (i < lat - 1) this.triN(s(a), s(c), s(d), a, c, d);
        } else {
          if (i > 0) this.tri(s(a), s(b), s(c));
          if (i < lat - 1) this.tri(s(a), s(c), s(d));
        }
      }
    }
    return this;
  }

  /**
   * 把 XY 平面上的多邊形（逆時針）沿 Z 拉伸，z 從 z0 到 z1。
   * 用於車體側面輪廓。凸或近凸的多邊形以扇形三角化。
   */
  prism(poly: number[][], z0: number, z1: number): this {
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const a = poly[i], b = poly[j];
      this.quad([a[0], a[1], z1], [a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1]);
    }
    for (let i = 1; i < n - 1; i++) {
      this.tri([poly[0][0], poly[0][1], z1], [poly[i][0], poly[i][1], z1], [poly[i + 1][0], poly[i + 1][1], z1]);
      this.tri([poly[0][0], poly[0][1], z0], [poly[i + 1][0], poly[i + 1][1], z0], [poly[i][0], poly[i][1], z0]);
    }
    return this;
  }

  /** 環（輪胎、方向盤），繞 Y 軸，主半徑 R、管半徑 r */
  torus(R: number, r: number, seg = 16, tube = 6): this {
    for (let i = 0; i < seg; i++) {
      const u0 = (i / seg) * Math.PI * 2, u1 = ((i + 1) / seg) * Math.PI * 2;
      for (let j = 0; j < tube; j++) {
        const v0 = (j / tube) * Math.PI * 2, v1 = ((j + 1) / tube) * Math.PI * 2;
        const P = (u: number, v: number) => [(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u)];
        const N = (u: number, v: number) => [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)];
        this.triN(P(u0, v0), P(u1, v1), P(u1, v0), N(u0, v0), N(u1, v1), N(u1, v0));
        this.triN(P(u0, v0), P(u0, v1), P(u1, v1), N(u0, v0), N(u0, v1), N(u1, v1));
      }
    }
    return this;
  }

  get vertexCount(): number {
    return this.nodes.length;
  }

  build(): MeshData {
    const count = this.nodes.length;
    const buf = new ArrayBuffer(Math.max(1, count) * VERTEX_BYTES);
    const f32 = new Float32Array(buf);
    const u8 = new Uint8Array(buf);
    const i8 = new Int8Array(buf);
    // 平滑法線（同節點、同位置的頂點平均）
    const smooth = new Float64Array(count * 3);
    const groups = new Map<string, number[]>();
    for (let v = 0; v < count; v++) {
      const key = `${this.nodes[v]}|${Math.round(this.pos[v * 3] * 500)}|${Math.round(this.pos[v * 3 + 1] * 500)}|${Math.round(this.pos[v * 3 + 2] * 500)}`;
      let g = groups.get(key);
      if (!g) { g = []; groups.set(key, g); }
      g.push(v);
    }
    for (const g of groups.values()) {
      let x = 0, y = 0, z = 0;
      for (const v of g) { x += this.nrm[v * 3]; y += this.nrm[v * 3 + 1]; z += this.nrm[v * 3 + 2]; }
      const l = Math.hypot(x, y, z) || 1;
      for (const v of g) { smooth[v * 3] = x / l; smooth[v * 3 + 1] = y / l; smooth[v * 3 + 2] = z / l; }
    }
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const q = (n: number) => Math.max(-127, Math.min(127, Math.round(n * 127)));
    for (let v = 0; v < count; v++) {
      const o = v * VERTEX_BYTES;
      const x = this.pos[v * 3], y = this.pos[v * 3 + 1], z = this.pos[v * 3 + 2];
      f32[o / 4] = x; f32[o / 4 + 1] = y; f32[o / 4 + 2] = z;
      if (x < minX) minX = x; if (y < minY) minY = y; if (z < minZ) minZ = z;
      if (x > maxX) maxX = x; if (y > maxY) maxY = y; if (z > maxZ) maxZ = z;
      i8[o + 12] = q(this.nrm[v * 3]); i8[o + 13] = q(this.nrm[v * 3 + 1]); i8[o + 14] = q(this.nrm[v * 3 + 2]);
      u8[o + 15] = this.nodes[v];
      u8[o + 16] = this.col[v * 4]; u8[o + 17] = this.col[v * 4 + 1]; u8[o + 18] = this.col[v * 4 + 2]; u8[o + 19] = this.col[v * 4 + 3];
      i8[o + 20] = q(smooth[v * 3]); i8[o + 21] = q(smooth[v * 3 + 1]); i8[o + 22] = q(smooth[v * 3 + 2]);
    }
    if (count === 0) { minX = minY = minZ = maxX = maxY = maxZ = 0; }
    const center: [number, number, number] = [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2];
    const radius = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) / 2;
    return { data: buf, count, center, radius };
  }
}
