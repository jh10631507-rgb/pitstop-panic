/**
 * 高架橋路段幾何（不依賴 DOM，可在 Web Worker 內執行，避免 120 fps 下建網格造成掉幀）。
 * 每 100 m 一段，頂點以該段起點為原點（相機相對繪製時不會有大座標誤差）。
 */
import { MeshBuilder } from '../render/mesh.ts';
import type { Road } from '../../shared/road.ts';
import { roadSample, makeRoadPoint, roadProject, makeProjection } from '../../shared/road.ts';
import { RACE, ROAD } from '../../shared/config.ts';
import { createRng } from '../../shared/rng.ts';
import { generateTraps } from '../../shared/traps.ts';
import type { Trap } from '../../shared/traps.ts';
import { TRAPS } from '../../shared/config.ts';

const trapCache = new WeakMap<Road, Trap[]>();
const TRAP_COLORS: Record<string, [string, string]> = {
  spikes: ['#9aa3ad', '#d8dde2'], oil: ['#141518', '#2a2c33'], mud: ['#6b4a2b', '#86603a'], pothole: ['#1e1f22', '#2c2d31'],
};

export const CHUNK_LENGTH = 100;

export interface ChunkResult {
  index: number;
  data: ArrayBuffer;
  count: number;
  center: [number, number, number];
  radius: number;
  origin: [number, number, number];
  s0: number;
}

export interface SignPlacement {
  /** 世界座標（招牌中心） */
  x: number; y: number; z: number;
  heading: number;
  label: string;
}

export function chunkCount(road: Road): number {
  return Math.ceil((road.sMax - road.sMin) / CHUNK_LENGTH);
}

export function chunkIndexAt(road: Road, s: number): number {
  return Math.floor((s - road.sMin) / CHUNK_LENGTH);
}

const ASPHALT_A = '#3c4046';
const ASPHALT_B = '#41454b';
const WHITE = '#e9e7e1';
const YELLOW = '#f2c230';
const CURB_TOP = '#bdb8ad';
const CURB_SIDE = '#c9c4b8';
const DECK_UNDER = '#7f7a72';
const RAIL = '#c4cbd3';
const RAIL_TOP = '#dde2e7';
const POST = '#8f98a2';
const PIER = '#a39e94';
const STEEL = '#5f666e';
const BUILDING_COLORS = ['#3d4a6b', '#4a5578', '#5b5f86', '#33405f', '#6a5a7e', '#56658a', '#4b4d6e', '#6e6a8f'];

/** 道路橫斷面：[內側, 外側, 顏色種類] */
const LANES: [number, number, 'asphalt' | 'white' | 'yellow'][] = [
  [-6.0, -5.325, 'asphalt'], [-5.325, -5.175, 'yellow'], [-5.175, -1.825, 'asphalt'], [-1.825, -1.675, 'white'],
  [-1.675, 1.675, 'asphalt'], [1.675, 1.825, 'white'], [1.825, 5.175, 'asphalt'], [5.175, 5.325, 'yellow'], [5.325, 6.0, 'asphalt'],
];

export function signPlacements(road: Road): SignPlacement[] {
  const out: SignPlacement[] = [];
  const pt = makeRoadPoint();
  for (let s = 500; s < RACE.FINISH_DISTANCE; s += 500) {
    roadSample(road, s, pt);
    out.push({ x: pt.x - pt.fx * 0.02, y: pt.y + 5.25, z: pt.z - pt.fz * 0.02, heading: pt.heading, label: `${((RACE.FINISH_DISTANCE - s) / 1000).toFixed(1)} km` });
  }
  roadSample(road, RACE.FINISH_DISTANCE, pt);
  out.push({ x: pt.x - pt.fx * 0.02, y: pt.y + 5.25, z: pt.z - pt.fz * 0.02, heading: pt.heading, label: 'FINISH' });
  roadSample(road, 0, pt);
  out.push({ x: pt.x - pt.fx * 0.02, y: pt.y + 5.25, z: pt.z - pt.fz * 0.02, heading: pt.heading, label: 'START' });
  return out;
}

export function buildChunk(road: Road, index: number, detail = 1): ChunkResult {
  const s0 = road.sMin + index * CHUNK_LENGTH;
  const s1 = Math.min(road.sMax, s0 + CHUNK_LENGTH);
  const origin = roadSample(road, s0, makeRoadPoint());
  const ox = origin.x, oy = origin.y, oz = origin.z;
  const b = new MeshBuilder();
  b.node = 0;
  const n = Math.round(s1 - s0);
  const P: { x: number; y: number; z: number; rx: number; rz: number; fx: number; fz: number; heading: number }[] = [];
  const pt = makeRoadPoint();
  for (let i = 0; i <= n; i++) {
    roadSample(road, s0 + i, pt);
    P.push({ x: pt.x - ox, y: pt.y - oy, z: pt.z - oz, rx: pt.rx, rz: pt.rz, fx: pt.fx, fz: pt.fz, heading: pt.heading });
  }
  const at = (i: number, lat: number, dy: number): number[] => [P[i].x + P[i].rx * lat, P[i].y + dy, P[i].z + P[i].rz * lat];

  // ── 路面 ──
  for (let i = 0; i < n; i++) {
    const s = s0 + i;
    for (const [a, c, kind] of LANES) {
      let col = Math.floor(s / 25) % 2 === 0 ? ASPHALT_A : ASPHALT_B;
      if (kind === 'yellow') col = YELLOW;
      else if (kind === 'white' && ((s % 10) + 10) % 10 < 4) col = WHITE;
      b.setColor(col);
      b.quad(at(i, a, 0), at(i, c, 0), at(i + 1, c, 0), at(i + 1, a, 0));
    }
  }
  // ── 道路陷阱（Phase 4，貼在路面上；黃黑警示線標出範圍） ──
  let traps = trapCache.get(road);
  if (!traps) { traps = generateTraps(road); trapCache.set(road, traps); }
  for (const tr of traps) {
    if (tr.s + TRAPS.LENGTH < s0 || tr.s >= s1) continue;
    const ia = Math.max(0, Math.round(tr.s - s0)), ib = Math.min(n, Math.round(tr.s + TRAPS.LENGTH - s0));
    if (ib <= ia) continue;
    const [c0, c1] = TRAP_COLORS[tr.kind];
    const l0 = tr.lateral - tr.halfWidth, l1 = tr.lateral + tr.halfWidth;
    for (let i = ia; i < ib; i++) {
      b.setColor(i % 2 === 0 ? c0 : c1, tr.kind === 'spikes' ? 0.15 : 0);
      const dy = tr.kind === 'pothole' ? 0.012 : 0.02;
      b.quad(at(i, l0, dy), at(i, l1, dy), at(i + 1, l1, dy), at(i + 1, l0, dy));
    }
    // 前方警示線
    const iw = Math.max(0, ia - 3);
    for (let k = 0; k < 8; k++) {
      const a = l0 + ((l1 - l0) * k) / 8, c = l0 + ((l1 - l0) * (k + 1)) / 8;
      b.setColor(k % 2 === 0 ? '#f2c230' : '#1d1e21');
      b.quad(at(iw, a, 0.03), at(iw, c, 0.03), at(Math.min(n, iw + 1), c, 0.03), at(Math.min(n, iw + 1), a, 0.03));
    }
  }

  // ── 起點、終點方格線（略高於路面） ──
  for (const lineS of [0, RACE.FINISH_DISTANCE]) {
    if (lineS < s0 || lineS >= s1 - 1) continue;
    const i = Math.round(lineS - s0);
    for (let row = 0; row < 2; row++) {
      for (let k = -6; k < 6; k++) {
        b.setColor((k + row) % 2 === 0 ? '#f4f2ec' : '#1d1e21');
        const ia = Math.min(n, i + row), ib = Math.min(n, i + row + 1);
        b.quad(at(ia, k, 0.03), at(ia, k + 1, 0.03), at(ib, k + 1, 0.03), at(ib, k, 0.03));
      }
    }
  }

  /** 沿道路的立面：facing = +1 法線朝道路右方（+R），-1 朝左方 */
  const wall = (i: number, lat: number, y0: number, y1: number, facing: number): void => {
    if (facing > 0) b.quad(at(i, lat, y0), at(i + 1, lat, y0), at(i + 1, lat, y1), at(i, lat, y1));
    else b.quad(at(i + 1, lat, y0), at(i, lat, y0), at(i, lat, y1), at(i + 1, lat, y1));
  };

  // ── 路緣、橋面側壁、橋底 ──
  for (let i = 0; i < n; i++) {
    for (const side of [-1, 1]) {
      const inner = 6.0 * side, outer = 6.6 * side;
      const [a, c] = side > 0 ? [inner, outer] : [outer, inner];
      b.setColor(CURB_TOP);
      b.quad(at(i, a, 0.18), at(i, c, 0.18), at(i + 1, c, 0.18), at(i + 1, a, 0.18));
      b.setColor(CURB_SIDE);
      wall(i, inner, 0, 0.18, -side);
      wall(i, outer, -1.3, 0.18, side);
      // 橋面側邊的白色飾帶（遠看能看出橋的輪廓）
      b.setColor('#e6e1d6');
      wall(i, 6.61 * side, -0.35, -0.15, side);
    }
    b.setColor(DECK_UNDER);
    b.quad(at(i, 6.6, -1.3), at(i, -6.6, -1.3), at(i + 1, -6.6, -1.3), at(i + 1, 6.6, -1.3));
  }

  // ── 護欄（波形鋼板簡化）與立柱 ──
  for (let i = 0; i < n; i++) {
    for (const side of [-1, 1]) {
      const f = 6.05 * side, bk = 6.2 * side;
      const y0 = 0.5, y1 = 0.86;
      b.setColor(RAIL);
      wall(i, f, y0, y1, -side);
      b.setColor('#a9b1ba');
      wall(i, f - 0.01 * side, 0.64, 0.7, -side);
      b.setColor(RAIL_TOP);
      const [a, c] = side > 0 ? [f, bk] : [bk, f];
      b.quad(at(i, a, y1), at(i, c, y1), at(i + 1, c, y1), at(i + 1, a, y1));
      b.setColor('#9ea6ae');
      wall(i, bk, y0, y1, side);
    }
    if ((Math.round(s0 + i) % 4) === 0) {
      for (const side of [-1, 1]) {
        const p = at(i, 6.3 * side, 0.18);
        b.setColor(POST);
        b.push().translate(p[0], p[1], p[2]).rotateY(P[i].heading).boxMinMax(-0.06, 0, -0.06, 0.06, 0.8, 0.06).pop();
      }
    }
  }

  // ── 橋墩（每 50 m） ──
  for (let i = 0; i < n; i++) {
    const s = Math.round(s0 + i);
    if (((s % 50) + 50) % 50 !== 25) continue;
    const c = at(i, 0, 0);
    const groundY = -oy;
    b.push().translate(c[0], c[1], c[2]).rotateY(P[i].heading);
    b.setColor(PIER);
    b.boxMinMax(-5.2, -2.4, -1.1, 5.2, -1.3, 1.1);
    b.setColor('#b3aea4');
    b.boxMinMax(-1.1, groundY - c[1], -0.9, 1.1, -2.4, 0.9);
    b.setColor('#8d887f');
    b.boxMinMax(-1.4, groundY - c[1], -1.2, 1.4, groundY - c[1] + 0.8, 1.2);
    b.pop();
  }

  // ── 路燈（每 50 m，左右交替） ──
  for (let i = 0; i < n; i++) {
    const s = Math.round(s0 + i);
    if (((s % 50) + 50) % 50 !== 0) continue;
    const side = ((s / 50) % 2 === 0) ? 1 : -1;
    const base = at(i, 6.42 * side, 0.18);
    b.push().translate(base[0], base[1], base[2]).rotateY(P[i].heading);
    b.setColor(STEEL);
    b.cylinder(0.1, 0.08, 8.2, 6, { smooth: false });
    b.boxMinMax(side > 0 ? -1.9 : 0, 8.1, -0.06, side > 0 ? 0 : 1.9, 8.25, 0.06);
    b.setColor('#ffd9a0', 255);
    b.boxMinMax(side > 0 ? -2.1 : 1.5, 7.98, -0.16, side > 0 ? -1.5 : 2.1, 8.1, 0.16);
    b.pop();
  }

  // ── 門架（每 500 m 距離牌、起點、終點） ──
  for (let i = 0; i < n; i++) {
    const s = Math.round(s0 + i);
    const isGantry = (s > 0 && s < RACE.FINISH_DISTANCE && s % 500 === 0) || s === 0 || s === RACE.FINISH_DISTANCE;
    if (!isGantry) continue;
    const c = at(i, 0, 0);
    b.push().translate(c[0], c[1], c[2]).rotateY(P[i].heading);
    const finish = s === RACE.FINISH_DISTANCE || s === 0;
    b.setColor(finish ? '#e8e3d8' : STEEL);
    for (const side of [-1, 1]) b.boxMinMax(side * 6.35 - 0.16, 0.18, -0.16, side * 6.35 + 0.16, 6.7, 0.16);
    b.boxMinMax(-6.5, 6.3, -0.2, 6.5, 6.75, 0.2);
    // 招牌背板（貼圖面朝來車方向 +Z，背面看到的是素面鋼板）
    b.setColor(finish ? '#2a2c31' : '#3d4a44');
    b.boxMinMax(-4.08, 4.2, -0.16, 4.08, 6.3, -0.04);
    if (finish) {
      b.setColor('#1d1e21');
      for (let k = -6; k < 6; k++) if (((k % 2) + 2) % 2 === 0) b.boxMinMax(k, 6.75, -0.21, k + 1, 7.05, 0.21);
      b.setColor('#f4f2ec');
      for (let k = -6; k < 6; k++) if (((k % 2) + 2) % 2 === 1) b.boxMinMax(k, 6.75, -0.21, k + 1, 7.05, 0.21);
    }
    b.pop();
  }

  // ── 城市（高架橋下方與兩側的建築） ──
  if (detail > 0) {
    const rng = createRng((road.seed ^ (index * 2654435761)) >>> 0);
    const proj = makeProjection();
    const count = Math.round(14 * detail);
    const groundY = -oy;
    for (let k = 0; k < count; k++) {
      const side = k % 2 === 0 ? 1 : -1;
      const si = rng.int(0, n);
      const lat = side * rng.range(26, 230);
      const w = rng.range(10, 26), d = rng.range(10, 26);
      const h = rng.range(8, 46) * (Math.abs(lat) > 120 ? 1.3 : 1);
      const p = at(si, lat, 0);
      // 確認不會撞到任何一段道路（包含遠處繞回來的彎道）
      roadProject(road, p[0] + ox, p[2] + oz, s0 + si, proj);
      if (Math.abs(proj.lateral) < 18 + Math.max(w, d) * 0.75 && h + groundY > proj.height - oy - 3) continue;
      const col = BUILDING_COLORS[rng.int(0, BUILDING_COLORS.length - 1)];
      b.push().translate(p[0], groundY, p[2]).rotateY(P[si].heading + rng.range(-0.15, 0.15));
      b.setColor(col);
      b.boxMinMax(-w / 2, 0, -d / 2, w / 2, h, d / 2, { bottom: true });
      // 窗戶燈帶
      b.setColor('#ffcf7a', 150);
      const floors = Math.floor(h / 3.4);
      for (let f = 1; f < floors; f++) {
        if (rng.chance(0.45)) continue;
        const y = f * 3.4;
        b.boxMinMax(-w / 2 - 0.05, y, -d / 2 - 0.05, w / 2 + 0.05, y + 0.7, d / 2 + 0.05, { top: true, bottom: true });
      }
      // 屋頂設備
      if (rng.chance(0.35)) {
        b.setColor('#2f3546');
        b.push().translate(rng.range(-w / 4, w / 4), h, rng.range(-d / 4, d / 4)).cylinder(1.4, 1.4, 2.6, 8, { smooth: false }).pop();
      }
      if (rng.chance(0.2)) {
        b.setColor('#ff5a4e', 255);
        b.box(0.4, 0.4, 0.4, 0, h + 3.2, 0);
        b.setColor('#2f3546');
        b.box(0.12, 3, 0.12, 0, h + 1.5, 0);
      }
      b.pop();
    }
  }

  const md = b.build();
  return {
    index,
    data: md.data,
    count: md.count,
    center: md.center,
    radius: md.radius,
    origin: [ox, oy, oz],
    s0,
  };
}

export { ROAD };
