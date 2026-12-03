/**
 * 程序化貼圖（純陣列繪製，固定 seed 可重現；不依賴 DOM/Canvas，Node 與瀏覽器相同結果）。
 * 輸出三張：albedo（sRGB）、ORM（G=粗糙度、B=金屬度）、normal。
 * 條紋、接縫、舊化皆以「高度 y / 板件座標」計算，所以不會有 UV 拉伸。
 */
import * as THREE from 'three';
import { ATLAS, SEG, TILES, columnInfo, type TileName } from './atlas.ts';
import { ARCH_Z, DOOR, SIDE_WINDOWS, STRIPES, SH } from './layout.ts';
import { createNoise2D, createRng } from './rng.ts';

export const PALETTE = Object.freeze({
  paint: '#E3D6B9',
  stripeMain: '#9E5736',
  stripeSecond: '#654735',
  rubber: '#373A38',
  metal: '#A5A7A0',
});

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const clamp = (x: number, a = 0, b = 1): number => (x < a ? a : x > b ? b : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export interface TexturePixels {
  size: number;
  albedo: Uint8Array;
  orm: Uint8Array;
  normal: Uint8Array;
  stats: { pristine: Record<string, [number, number, number]>; seed: number };
}

interface Layers {
  n: number;
  col: Float32Array; // rgb
  rough: Float32Array;
  metal: Float32Array;
  height: Float32Array;
}

function newLayers(n: number): Layers {
  return { n, col: new Float32Array(n * n * 3), rough: new Float32Array(n * n), metal: new Float32Array(n * n), height: new Float32Array(n * n) };
}

function setPix(L: Layers, x: number, y: number, c: [number, number, number], r: number, m: number): void {
  const i = y * L.n + x;
  L.col[i * 3] = c[0];
  L.col[i * 3 + 1] = c[1];
  L.col[i * 3 + 2] = c[2];
  L.rough[i] = r;
  L.metal[i] = m;
}

function blend(L: Layers, x: number, y: number, c: [number, number, number], a: number, rough?: number, metal?: number, h?: number): void {
  const xx = ((x % L.n) + L.n) % L.n;
  if (y < 0 || y >= L.n || a <= 0) return;
  const i = y * L.n + xx;
  L.col[i * 3] = mix(L.col[i * 3]!, c[0], a);
  L.col[i * 3 + 1] = mix(L.col[i * 3 + 1]!, c[1], a);
  L.col[i * 3 + 2] = mix(L.col[i * 3 + 2]!, c[2], a);
  if (rough !== undefined) L.rough[i] = mix(L.rough[i]!, rough, a);
  if (metal !== undefined) L.metal[i] = mix(L.metal[i]!, metal, a);
  if (h !== undefined) L.height[i] = mix(L.height[i]!, h, a);
}

function line(L: Layers, x0: number, y0: number, x1: number, y1: number, c: [number, number, number], a: number, rough: number, metal: number, h: number): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    blend(L, Math.round(x0 + dx * t), Math.round(y0 + dy * t), c, a, rough, metal, h);
  }
}

const TILE_BASE: Record<TileName, { c: [number, number, number]; r: number; m: number }> = {
  interior: { c: [0.78, 0.74, 0.64], r: 0.65, m: 0 },
  floor: { c: [0.2, 0.17, 0.14], r: 0.8, m: 0 },
  roof: { c: [0.8, 0.76, 0.66], r: 0.72, m: 0 },
  under: { c: [0.13, 0.12, 0.11], r: 0.92, m: 0 },
  rubber: { c: hex(PALETTE.rubber), r: 0.85, m: 0 },
  metal: { c: hex(PALETTE.metal), r: 0.42, m: 0.9 },
  housing: { c: [0.11, 0.11, 0.12], r: 0.6, m: 0 },
  skirt: { c: hex(PALETTE.stripeSecond), r: 0.62, m: 0 },
};

export function generateBodyTexturePixels(seed: number, size: 1024 | 512 = 1024): TexturePixels {
  const N = 1024;
  const L = newLayers(N);
  const rng = createRng(seed);
  const nA = createNoise2D(seed ^ 0x1111);
  const nB = createNoise2D(seed ^ 0x2222);
  const nC = createNoise2D(seed ^ 0x3333);
  const fbm = (nz: (x: number, y: number) => number, x: number, y: number): number => nz(x, y) * 0.55 + nz(x * 2.1, y * 2.1) * 0.3 + nz(x * 4.3, y * 4.3) * 0.15;

  const cPaint = hex(PALETTE.paint);
  const cMain = hex(PALETTE.stripeMain);
  const cSec = hex(PALETTE.stripeSecond);
  const pristine: Record<string, [number, number, number]> = {
    paint: cPaint,
    stripeMain: cMain,
    stripeSecond: cSec,
    rubber: hex(PALETTE.rubber),
    metal: hex(PALETTE.metal),
  };

  /* ---------- 其他材質分區 ---------- */
  for (const name of Object.keys(TILES) as TileName[]) {
    const [u0, v0, u1, v1] = TILES[name];
    const b = TILE_BASE[name];
    const x0 = Math.floor(u0 * N);
    const x1 = Math.floor(u1 * N);
    const y0 = Math.floor(v0 * N);
    const y1 = Math.floor(v1 * N);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const nz = fbm(nA, x * 0.012, y * 0.012);
        const fine = nB(x * 0.5, y * 0.5);
        const k = 1 + (nz - 0.5) * 0.07 + (fine - 0.5) * 0.025;
        let col: [number, number, number] = [b.c[0] * k, b.c[1] * k, b.c[2] * k];
        let rough = b.r + (nz - 0.5) * 0.15;
        let h = (fine - 0.5) * 0.3;
        if (name === 'interior') {
          // 木紋橫線＋下緣刮痕
          const ty = (y - y0) / (y1 - y0);
          const grain = Math.sin(ty * 24 + nz * 6) * 0.006;
          col = [col[0] + grain, col[1] + grain, col[2] + grain];
          if (ty < 0.12) col = [col[0] * 0.88, col[1] * 0.86, col[2] * 0.82];
        } else if (name === 'floor') {
          const streak = nC(x * 0.01, y * 0.4);
          col = [col[0] * (0.85 + streak * 0.3), col[1] * (0.85 + streak * 0.3), col[2] * (0.85 + streak * 0.3)];
        } else if (name === 'roof') {
          // 防滑條：沿車長方向的細溝
          const rib = Math.sin(((y - y0) / (y1 - y0)) * Math.PI * 2 * 11);
          h += rib > 0.6 ? 0.5 : 0;
          const dirt = smooth(0.5, 0.85, fbm(nB, x * 0.02, y * 0.02));
          col = [mix(col[0], 0.5, dirt * 0.35), mix(col[1], 0.45, dirt * 0.35), mix(col[2], 0.36, dirt * 0.35)];
        } else if (name === 'under') {
          if (nC(x * 0.05, y * 0.05) > 0.93) col = [0.2, 0.14, 0.1];
        }
        setPix(L, x, y, [clamp(col[0]), clamp(col[1]), clamp(col[2])], clamp(rough, 0.2, 1), b.m);
        L.height[y * N + x] = h;
      }
    }
  }
  // 金屬分區刮痕、橡膠壓紋
  for (let i = 0; i < 140; i++) {
    const [u0, v0, u1, v1] = TILES.metal;
    const x = rng.range(u0 * N, u1 * N - 40);
    const y = rng.range(v0 * N + 4, v1 * N - 4);
    line(L, x, y, x + rng.range(8, 40), y + rng.range(-2, 2), [0.78, 0.78, 0.75], 0.5, 0.3, 0.95, -0.4);
  }

  /* ---------- 外殼環繞烤漆 ---------- */
  const py0 = Math.floor(ATLAS.paintV0 * N);
  const colInfo = Array.from({ length: N }, (_, x) => columnInfo((x + 0.5) / N));
  const yOf = (py: number): number => ATLAS.paintY0 + (((py + 0.5) / N - ATLAS.paintV0) / (ATLAS.paintV1 - ATLAS.paintV0)) * (ATLAS.paintY1 - ATLAS.paintY0);
  const pyOf = (y: number): number => Math.round(((y - ATLAS.paintY0) / (ATLAS.paintY1 - ATLAS.paintY0) * (ATLAS.paintV1 - ATLAS.paintV0) + ATLAS.paintV0) * N);

  const wStripe = (info: { seg: string; z?: number }): number => {
    if (info.seg === 'F' || info.seg === 'FR' || info.seg === 'FL') return 0;
    if (info.seg === 'B' || info.seg === 'RR' || info.seg === 'RL') return 1;
    const z = info.z ?? 0;
    return clamp((STRIPES.stepZ[0] - z) / (STRIPES.stepZ[0] - STRIPES.stepZ[1]));
  };
  const band = (b: { main: number[]; second: number[] }, w: number, key: 'main' | 'second'): [number, number] => {
    const f = STRIPES.front[key];
    const r = STRIPES.rear[key];
    void b;
    return [mix(f[0], r[0], w), mix(f[1], r[1], w)];
  };

  // 開口（用來做邊緣磨損與雨痕）：每側 z,y 矩形
  const holes = (side: string): { z0: number; z1: number; y0: number; y1: number }[] => {
    const out: { z0: number; z1: number; y0: number; y1: number }[] = [];
    for (const w of SIDE_WINDOWS) {
      if (w.side !== side) continue;
      let z0 = Infinity, z1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of w.poly) { z0 = Math.min(z0, p[0]); z1 = Math.max(z1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
      out.push({ z0, z1, y0, y1 });
    }
    if (side === 'R') out.push({ z0: DOOR.z0, z1: DOOR.z1, y0: DOOR.y0, y1: DOOR.y1 });
    return out;
  };
  const holeSets: Record<string, ReturnType<typeof holes>> = { L: holes('L'), R: holes('R') };
  const archZ = [ARCH_Z.front, ARCH_Z.rear];

  const cMud: [number, number, number] = [0.42, 0.33, 0.22];
  const cRust: [number, number, number] = [0.48, 0.26, 0.13];
  const cDust: [number, number, number] = [0.6, 0.52, 0.4];
  const cMetalChip: [number, number, number] = [0.62, 0.62, 0.6];

  for (let py = py0; py < N; py++) {
    const y = yOf(py);
    for (let px = 0; px < N; px++) {
      const info = colInfo[px]!;
      const side = info.seg === 'L' || info.seg === 'R';
      const z = info.z;
      const w = wStripe(info);
      let col: [number, number, number] = [cPaint[0], cPaint[1], cPaint[2]];
      let rough = 0.42;
      let h = 0;
      let isPaint = true;

      // 條紋（以高度與 z 計算）
      const bm = band({ main: [], second: [] }, w, 'main');
      const bs = band({ main: [], second: [] }, w, 'second');
      const px1 = 1 / ((ATLAS.paintY1 - ATLAS.paintY0) / (ATLAS.paintV1 - ATLAS.paintV0) / N); // 每像素公尺倒數
      const edge = (lo: number, hi: number): number => clamp((y - lo) * px1 + 0.5) * clamp((hi - y) * px1 + 0.5);
      const aM = edge(bm[0], bm[1]);
      const aS = edge(bs[0], bs[1]);
      const aT = edge(STRIPES.roofTrim[0], STRIPES.roofTrim[1]);
      if (aS > 0) { col = [mix(col[0], cSec[0], aS), mix(col[1], cSec[1], aS), mix(col[2], cSec[2], aS)]; rough = mix(rough, 0.38, aS); h += aS * 0.25; }
      if (aM > 0) { col = [mix(col[0], cMain[0], aM), mix(col[1], cMain[1], aM), mix(col[2], cMain[2], aM)]; rough = mix(rough, 0.38, aM); h += aM * 0.25; }
      if (aT > 0) { col = [mix(col[0], cSec[0], aT), mix(col[1], cSec[1], aT), mix(col[2], cSec[2], aT)]; h += aT * 0.2; }
      // 下緣整圈深棕裙板帶（y<0.65 ＝ yn 0.217），前後面板亦有；側面另有裙板零件
      const aK = clamp((SH.ySkirtTop - y) * px1 + 0.5);
      if (aK > 0) { col = [mix(col[0], cSec[0], aK), mix(col[1], cSec[1], aK), mix(col[2], cSec[2], aK)]; rough = mix(rough, 0.6, aK); h += aK * 0.15; }
      const stripe = Math.max(aM, aS, aT, aK);

      // 以公尺座標取噪聲（水平解析度只有約 36 px/m，所以細節頻率受限，避免木紋狀拉伸）
      const sM = (px / N) * SEG.total;
      const lo = fbm(nA, sM * 0.45, y * 0.45);
      const mid = fbm(nB, sM * 1.7, y * 1.7);
      const fine = nC(sM * 6, y * 6);

      // 日曬褪色（上方偏粉白、偏黃）
      const sun = smooth(1.9, 3.05, y) * (0.5 + lo * 0.7);
      col = [mix(col[0], Math.min(1, col[0] * 1.03 + 0.03), sun * 0.5), mix(col[1], Math.min(1, col[1] * 1.0 + 0.025), sun * 0.5), mix(col[2], col[2] * 0.93 + 0.02, sun * 0.5)];
      rough += sun * 0.12;
      // 板件色差與橘皮
      const kk = 1 + (lo - 0.5) * 0.06 + (fine - 0.5) * 0.012;
      col = [col[0] * kk, col[1] * kk, col[2] * kk];
      rough += (mid - 0.5) * 0.12;
      h += (fine - 0.5) * 0.05;

      // 下半部灰塵
      const dustK = smooth(1.35, 0.4, y) * (0.45 + mid * 0.8);
      col = [mix(col[0], cDust[0], dustK * 0.32), mix(col[1], cDust[1], dustK * 0.32), mix(col[2], cDust[2], dustK * 0.32)];
      rough = mix(rough, 0.82, dustK * 0.5);

      // 輪拱泥漿（側面，沿 z 靠近輪拱，向上噴濺）
      if (side && z !== undefined) {
        let mud = 0;
        for (const az of archZ) {
          const dz = (z - az) / 1.25;
          const dy = (y - 0.45) / 0.85;
          const d = Math.sqrt(dz * dz + dy * dy);
          mud = Math.max(mud, smooth(1.0, 0.25, d) * smooth(0.38, 0.72, fbm(nC, sM * 2.2, y * 2.2) + 0.18 * (1 - d)));
        }
        if (mud > 0) {
          col = [mix(col[0], cMud[0], mud * 0.7), mix(col[1], cMud[1], mud * 0.7), mix(col[2], cMud[2], mud * 0.7)];
          rough = mix(rough, 0.95, mud * 0.8);
          h += mud * 0.15;
        }
      }

      // 局部鏽蝕：下緣與輪拱附近、低頻噪聲高值
      {
        const rZone = smooth(1.15, 0.45, y);
        const rn = fbm(nB, sM * 1.4 + 17, y * 1.4);
        const rust = smooth(0.66, 0.78, rn) * rZone;
        if (rust > 0) {
          const rr = 0.8 + fine * 0.4;
          col = [mix(col[0], cRust[0] * rr, rust * 0.8), mix(col[1], cRust[1] * rr, rust * 0.8), mix(col[2], cRust[2] * rr, rust * 0.8)];
          rough = mix(rough, 0.92, rust);
          h -= rust * 0.2;
        }
      }

      // 邊緣磨損：窗/門口、車頂下緣
      if (side && z !== undefined) {
        const hs = holeSets[info.seg]!;
        let dmin = 9;
        for (const hh of hs) {
          const dz = Math.max(hh.z0 - z, 0, z - hh.z1);
          const dy = Math.max(hh.y0 - y, 0, y - hh.y1);
          dmin = Math.min(dmin, Math.hypot(dz, dy));
        }
        const dRoof = SH.yWall - y;
        const dBot = y - 0.65;
        const dd = Math.min(dmin, Math.abs(dRoof), Math.abs(dBot));
        const wear = smooth(0.035, 0.0, dd) * smooth(0.62, 0.82, mid + (fine - 0.5) * 0.4);
        if (wear > 0) {
          col = [mix(col[0], cMetalChip[0], wear * 0.7), mix(col[1], cMetalChip[1], wear * 0.7), mix(col[2], cMetalChip[2], wear * 0.7)];
          rough = mix(rough, 0.6, wear);
          L.metal[py * N + px] = wear * 0.5;
          h -= wear * 0.2;
        }
      }

      // 板件接縫（直縫、橫縫）
      let seam = 0;
      if (side && z !== undefined) {
        for (const sz of [-4.55, -0.05, 3.0]) seam = Math.max(seam, smooth(0.0095, 0.0, Math.abs(z - sz)));
      } else if (info.seg === 'F' && info.x !== undefined) {
        seam = Math.max(seam, smooth(0.0095, 0.0, Math.abs(info.x)));
      }
      seam = Math.max(seam, smooth(0.0075, 0.0, Math.abs(y - 0.93)), smooth(0.0075, 0.0, Math.abs(y - 2.64)));
      if (seam > 0 && !stripe) {
        col = [col[0] * (1 - 0.4 * seam), col[1] * (1 - 0.42 * seam), col[2] * (1 - 0.46 * seam)];
        h -= seam * 1.0;
        rough = mix(rough, 0.7, seam);
      }

      setPix(L, px, py, [clamp(col[0]), clamp(col[1]), clamp(col[2])], clamp(rough, 0.2, 1), L.metal[py * N + px] ?? 0);
      L.height[py * N + px] = h;
      void isPaint;
    }
  }

  // 細刮痕（水平為主）
  const scratchCount = 130;
  for (let i = 0; i < scratchCount; i++) {
    const x = rng.range(0, N);
    const y = rng.range(py0 + 8, N - 8);
    const lenPx = rng.range(6, 36);
    const ang = rng.range(-0.25, 0.25) + (rng.next() < 0.15 ? Math.PI / 2 : 0);
    const deep = rng.next() < 0.18;
    line(L, x, y, x + Math.cos(ang) * lenPx, y + Math.sin(ang) * lenPx * 0.8, deep ? cMetalChip : [0.93, 0.89, 0.8], deep ? 0.5 : 0.22, deep ? 0.55 : 0.3, deep ? 0.4 : 0, -0.6);
  }
  // 窗下雨痕
  for (const side of ['L', 'R']) {
    for (const hh of holeSets[side]!) {
      if (hh.y0 < 1.0) continue;
      const nStreak = Math.round((hh.z1 - hh.z0) * 3);
      for (let i = 0; i < nStreak; i++) {
        const z = rng.range(hh.z0, hh.z1);
        // z → 像素 x（以該側的 columnInfo 反查）
        let bestX = -1;
        let bestD = 9;
        for (let x = 0; x < N; x++) {
          const ci = colInfo[x]!;
          if (ci.seg !== side || ci.z === undefined) continue;
          const d = Math.abs(ci.z - z);
          if (d < bestD) { bestD = d; bestX = x; }
        }
        if (bestX < 0) continue;
        const yStart = pyOf(hh.y0 - 0.02);
        const lenPx = Math.round(rng.range(18, 60));
        for (let k = 0; k < lenPx; k++) blend(L, bestX, yStart - k, [0.68, 0.62, 0.5], 0.13 * (1 - k / lenPx), 0.7, 0, undefined);
      }
    }
  }

  /* ---------- 輸出 ---------- */
  const out = N === size ? L : downsample(L, size);
  const n = out.n;
  const albedo = new Uint8Array(n * n * 4);
  const orm = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    albedo[i * 4] = Math.round(clamp(out.col[i * 3]!) * 255);
    albedo[i * 4 + 1] = Math.round(clamp(out.col[i * 3 + 1]!) * 255);
    albedo[i * 4 + 2] = Math.round(clamp(out.col[i * 3 + 2]!) * 255);
    albedo[i * 4 + 3] = 255;
    orm[i * 4] = 255;
    orm[i * 4 + 1] = Math.round(clamp(out.rough[i]!) * 255);
    orm[i * 4 + 2] = Math.round(clamp(out.metal[i]!) * 255);
    orm[i * 4 + 3] = 255;
  }
  const normal = new Uint8Array(n * n * 4);
  const strength = n === 1024 ? 1.6 : 1.1;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const hL = out.height[y * n + ((x - 1 + n) % n)]!;
      const hR = out.height[y * n + ((x + 1) % n)]!;
      const hD = out.height[Math.max(0, y - 1) * n + x]!;
      const hU = out.height[Math.min(n - 1, y + 1) * n + x]!;
      let nx = (hL - hR) * strength * 0.5;
      let ny = (hD - hU) * strength * 0.5;
      const nz = 1;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l;
      const i = (y * n + x) * 4;
      normal[i] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      normal[i + 2] = Math.round(((nz / l) * 0.5 + 0.5) * 255);
      normal[i + 3] = 255;
    }
  }
  return { size: n, albedo, orm, normal, stats: { pristine, seed } };
}

function downsample(L: Layers, size: number): Layers {
  const f = L.n / size;
  const o = newLayers(size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, ro = 0, me = 0, h = 0;
      for (let j = 0; j < f; j++) {
        for (let i = 0; i < f; i++) {
          const k = (y * f + j) * L.n + (x * f + i);
          r += L.col[k * 3]!; g += L.col[k * 3 + 1]!; b += L.col[k * 3 + 2]!;
          ro += L.rough[k]!; me += L.metal[k]!; h += L.height[k]!;
        }
      }
      const c = f * f;
      const o2 = y * size + x;
      o.col[o2 * 3] = r / c; o.col[o2 * 3 + 1] = g / c; o.col[o2 * 3 + 2] = b / c;
      o.rough[o2] = ro / c; o.metal[o2] = me / c; o.height[o2] = h / c;
    }
  }
  return o;
}

export interface BodyTextures {
  albedo: THREE.DataTexture;
  orm: THREE.DataTexture;
  normal: THREE.DataTexture;
  size: number;
  pixels: TexturePixels;
  dispose(): void;
}

export function createBodyTextures(opts: { seed: number; size?: 1024 | 512 }): BodyTextures {
  const pixels = generateBodyTexturePixels(opts.seed, opts.size ?? 1024);
  const mk = (data: Uint8Array, srgb: boolean, name: string): THREE.DataTexture => {
    const t = new THREE.DataTexture(data as unknown as Uint8Array<ArrayBuffer>, pixels.size, pixels.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.wrapT = THREE.ClampToEdgeWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.name = name;
    t.needsUpdate = true;
    return t;
  };
  const albedo = mk(pixels.albedo, true, 'MegaRV_Albedo');
  const orm = mk(pixels.orm, false, 'MegaRV_ORM');
  const normal = mk(pixels.normal, false, 'MegaRV_Normal');
  return {
    albedo,
    orm,
    normal,
    size: pixels.size,
    pixels,
    dispose() {
      albedo.dispose();
      orm.dispose();
      normal.dispose();
    },
  };
}
