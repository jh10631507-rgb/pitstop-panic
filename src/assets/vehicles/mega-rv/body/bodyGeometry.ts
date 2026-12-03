/**
 * Mega-RV 主車殼程序化幾何。所有部件以 Acc（頂點累加器）輸出，名稱對應節點階層。
 * 座標：X 右、Y 上、Z 前（車頭 +Z）。右側 +X 有乘客門。
 */
import { warpParts, Y_NODES } from './warp.ts';
import { VEHICLE_DIMENSIONS as D } from '../VehicleDimensions.ts';
import {
  ARCH, ARCH_Z, DOOR, FRONT_POCKETS, HATCH, REAR_POCKETS, REAR_WINDOW, ROOF_HATCH, SH, SIDE_WINDOWS, TAU, WINDSHIELD,
  frontDepth, xcFront, xcRear, zFrontAt, zcFront, zcRear, FLOOR, type Side, type WindowDef,
} from './layout.ts';
import { ATLAS, paintV, tileUV, uCorner, uFront, uRear, uSide, TILES, TOTAL, type TileName } from './atlas.ts';
import {
  accAppend, add, arcPts, buildFlatPoly, buildGrid, buildPanel, ccw, cross, dot, len, mul, newAcc, norm, offsetPoly,
  roundPoly, roundedRect, sub, type Acc, type Frame, type V2, type V3,
} from './geomKit.ts';

export interface Quality {
  name: 'LOD0' | 'LOD1' | 'LOD2';
  cornerF: number;
  cornerR: number;
  winSegs: number;
  roofBez: number;
  archSegs: number;
  interior: boolean;
  frames: boolean;
  trim: boolean;
  pockets: boolean;
  reveals: boolean;
}

export const QUALITY: Record<Quality['name'], Quality> = {
  LOD0: { name: 'LOD0', cornerF: 6, cornerR: 6, winSegs: 2, roofBez: 4, archSegs: 8, interior: true, frames: true, trim: true, pockets: true, reveals: true },
  LOD1: { name: 'LOD1', cornerF: 3, cornerR: 3, winSegs: 1, roofBez: 3, archSegs: 5, interior: false, frames: false, trim: true, pockets: false, reveals: true },
  LOD2: { name: 'LOD2', cornerF: 2, cornerR: 2, winSegs: 0, roofBez: 2, archSegs: 4, interior: false, frames: false, trim: false, pockets: false, reveals: false },
};

export type PartMap = Record<string, Acc>;

const T = SH.wall;
const sgn = (s: Side): 1 | -1 => (s === 'R' ? 1 : -1);
const HALF_PI = Math.PI / 2;

/** 擋風兩片玻璃開口（面板局部座標 x,t），中間保留立柱。 */
function windshieldHoles(q: Quality): V2[][] {
  const w = (WINDSHIELD.halfW - WINDSHIELD.pillarHalf) / 2 * 2;
  const cx = (WINDSHIELD.halfW + WINDSHIELD.pillarHalf) / 2;
  const cy = (WINDSHIELD.tBottom + WINDSHIELD.tTop) / 2;
  return [-1, 1].map((sg) => ccw(roundedRect(sg * cx, cy, w, WINDSHIELD.tTop - WINDSHIELD.tBottom, WINDSHIELD.radius, Math.max(1, q.winSegs))));
}

/* ------------------------------------------------------------------ UV 工具 */
const paintUvSide = (side: Side) => (p: V3): V2 => [uSide(side, p[2], p[1]), paintV(p[1])];
const tileFn =
  (tile: TileName, sx: (p: V3) => number, ty: (p: V3) => number) =>
  (p: V3): V2 =>
    tileUV(tile, sx(p), ty(p));
/** 內裝 UV：以 11.6 m 為單位的等向世界座標投影（長邊不超過 tile 範圍 → 不會 clamp 拉絲）。依面朝向選擇投影平面。 */
const interiorUv = (p: V3, n?: V3): V2 => {
  const nn: V3 = n ?? (p[1] > 2.6 || p[1] < 0.7 ? [0, 1, 0] : Math.abs(p[0]) > 1.0 ? [1, 0, 0] : [0, 0, 1]);
  const ax = Math.abs(nn[0]), ay = Math.abs(nn[1]), az = Math.abs(nn[2]);
  const [W, Hm] = TW('interior');
  let s: number, t: number;
  if (ay >= ax && ay >= az) { s = (p[2] + 5.8) / W; t = (p[0] + 1.4) / Hm; }
  else if (ax >= az) { s = (p[2] + 5.8) / W; t = (p[1] - 0.3) / Hm; }
  else { s = (p[0] + 1.4) / W; t = (p[1] - 0.3) / Hm; }
  return tileUV('interior', s, t);
};
const TW = (name: TileName): [number, number] => [(TILES[name][2] - TILES[name][0]) * TOTAL, (TILES[name][3] - TILES[name][1]) * TOTAL];
/**
 * 法線感知的等向 tile 投影（D-R02-001）：依面法線主軸選擇投影平面，避免與投影平面垂直的反壁塌縮成零 UV 面積；
 * 每種 tile 的 (寬 W 公尺, 高 Hm 公尺) 固定 → 每種 tile 內貼圖密度恆定。
 */
const projTile =
  (tile: TileName, W: number, Hm: number, zo: number, xo: number, yo: number) =>
  (p: V3, n?: V3): V2 => {
    const nn: V3 = n ?? [1, 0, 0];
    const ax = Math.abs(nn[0]), ay = Math.abs(nn[1]), az = Math.abs(nn[2]);
    if (ay >= ax && ay >= az) return tileUV(tile, (p[2] + zo) / W, (p[0] + xo) / Hm);
    if (ax >= az) return tileUV(tile, (p[2] + zo) / W, (p[1] + yo) / Hm);
    return tileUV(tile, (p[0] + xo) / W, (p[1] + yo) / Hm);
  };
const housingUv = projTile('housing', TW('housing')[0], TW('housing')[1], 3.5, 3.5, -0.3);
const rubberUv = projTile('rubber', 12, 6, 6, 1.4, 0);
const metalUv = projTile('metal', 12, 6, 6, 1.4, 0);
const floorUv = tileFn('floor', (p) => (p[2] + 5.8) / TW('floor')[0], (p) => (p[0] + 1.4) / TW('floor')[1]);
const roofUv = tileFn('roof', (p) => (p[2] + 5.8) / TW('roof')[0], (p) => (p[0] + 1.4) / TW('roof')[1]);
const skirtUv = projTile('skirt', 11.6, 5.8, 5.8, 1.4, -0.38); // 等向（256×128 px ↔ 11.6×5.8 m）

/* ------------------------------------------------------------------ 輪廓建構器 */
class PB {
  pts: V2[] = [];
  rim: boolean[] = [];
  add(p: V2, rimNext: boolean): void {
    this.pts.push(p);
    this.rim.push(rimNext);
  }
}

/** 輪拱弧線角度（由左到右，z 遞增）。 */
function archAngles(n: number, r: number): number[] {
  const a0 = Math.asin((D.floorHeight - ARCH.centerY) / r);
  const out: number[] = [];
  for (let k = 0; k <= n; k++) out.push(Math.PI - a0 - (k * (Math.PI - 2 * a0)) / n);
  return out;
}
const archPoint = (zc: number, r: number, a: number): V2 => [zc + r * Math.cos(a), ARCH.centerY + r * Math.sin(a)];

interface SideOutline {
  outline: V2[];
  rim: boolean[];
}

/** 側板輪廓（z,y），CCW：底（含輪拱/車門缺口）→ 前緣（傾斜）→ 頂 → 後緣。yTop 決定頂邊高度。 */
function sideOutline(side: Side, q: Quality, yTop: number, forInner: boolean): SideOutline {
  const pb = new PB();
  const yb = SH.ySkirtTop;
  pb.add([zcRear, yb], false);
  const notches: { z: number; kind: 'arch' | 'door' }[] = [{ z: ARCH_Z.rear, kind: 'arch' }];
  if (side === 'R') notches.push({ z: (DOOR.z0 + DOOR.z1) / 2, kind: 'door' });
  notches.push({ z: ARCH_Z.front, kind: 'arch' });
  for (const n of notches) {
    if (n.kind === 'arch') {
      const ang = archAngles(q.archSegs, ARCH.r);
      ang.forEach((a, i) => pb.add(archPoint(n.z, ARCH.r, a), i < ang.length - 1));
      // 最後一點之後接底邊（無邊緣側面）
      pb.rim[pb.rim.length - 1] = false;
    } else {
      const r = DOOR.radius;
      const poly: V2[] = [
        [DOOR.z0, DOOR.y0],
        [DOOR.z1, DOOR.y0],
        [DOOR.z1, DOOR.y1],
        [DOOR.z0, DOOR.y1],
      ];
      // 由左下起，上行、橫越、下行（z 遞增方向仍 CCW 於外輪廓）
      pb.add([DOOR.z0, DOOR.y0], true);
      const segs = Math.max(1, q.winSegs);
      const topL = arcPts(DOOR.z0 + r, DOOR.y1 - r, r, Math.PI, Math.PI / 2, segs);
      const topR = arcPts(DOOR.z1 - r, DOOR.y1 - r, r, Math.PI / 2, 0, segs);
      void poly;
      topL.forEach((p) => pb.add(p, true));
      topR.forEach((p) => pb.add(p, true));
      pb.add([DOOR.z1, DOOR.y0], false);
    }
  }
  const zb = zcFront(yb);
  pb.add([zb, yb], false);
  pb.add([zcFront(1.35), 1.35], false);
  pb.add([zcFront(1.86), 1.86], false);
  pb.add([zcFront(yTop), yTop], false);
  pb.add([zcRear, yTop], false);
  void forInner;
  void side;
  return { outline: pb.pts, rim: pb.rim };
}

function windowHole(w: WindowDef, q: Quality): V2[] {
  return ccw(roundPoly(w.poly, w.radius, q.winSegs));
}

function sideFrame(side: Side, x: number): Frame {
  return { origin: [x, 0, 0], u: [0, 0, 1], v: [0, 1, 0], normal: [sgn(side), 0, 0] };
}

/* ------------------------------------------------------------------ 側板 / 內牆 */
function buildSide(side: Side, q: Quality, parts: PartMap): void {
  const so = sideOutline(side, q, SH.yWall, false);
  const si = sideOutline(side, q, SH.yCeil, true);
  const windows = SIDE_WINDOWS.filter((w) => w.side === side).map((w) => windowHole(w, q));
  const pockets = q.pockets
    ? [{ poly: ccw(roundedRect((HATCH.z0 + HATCH.z1) / 2, (HATCH.y0 + HATCH.y1) / 2, HATCH.z1 - HATCH.z0, HATCH.y1 - HATCH.y0, HATCH.radius, 1)), depth: HATCH.depth }]
    : [];
  const res = buildPanel({
    frame: sideFrame(side, sgn(side) * SH.halfW),
    outline: so.outline,
    innerOutline: si.outline,
    holes: windows,
    pockets,
    thickness: T,
    rim: (i) => so.rim[i] === true,
    uvOuter: paintUvSide(side),
    uvInner: interiorUv,
    uvReveal: rubberUv,
    uvPocket: paintUvSide(side),
    walls: q.reveals,
  });
  parts[`${side === 'L' ? 'LeftShell' : 'RightShell'}`] = res.shell;
  if (q.interior) parts[`InteriorWall_${side}`] = res.inner;
}

/* ------------------------------------------------------------------ 前面板 */
function frameFromProfile(y0: number, y1: number): { frame: Frame; L: number; n: V3 } {
  const z0 = zFrontAt(y0);
  const z1 = zFrontAt(y1);
  const v = norm([0, y1 - y0, z1 - z0]);
  const n = norm(cross([1, 0, 0], v));
  return { frame: { origin: [0, y0, z0], u: [1, 0, 0], v, normal: n, depthDir: [0, 0, -1] }, L: Math.hypot(y1 - y0, z1 - z0), n };
}

function frontPanels(q: Quality, parts: PartMap): { frontInner: Acc } {
  const shell = newAcc();
  const inner = newAcc();
  const a = xcFront;

  // F1 下面板（近垂直）：水箱護罩/頭燈/方向燈凹槽
  {
    const fr = frameFromProfile(SH.yBot, 1.35);
    const pk = q.pockets
      ? Object.values(FRONT_POCKETS).map((b) => ({ poly: ccw(roundedRect((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b[1] - b[0], b[3] - b[2], 0.05, 1)), depth: 0.05 }))
      : [];
    const outline: V2[] = [[-a, 0], [a, 0], [a, fr.L], [-a, fr.L]];
    const yBase = SH.yBot;
    const toB = (y: number): number => y - yBase;
    const pk2 = pk.map((p) => ({ poly: p.poly.map((c) => [c[0], toB(c[1])] as V2), depth: p.depth }));
    const res = buildPanel({
      frame: fr.frame,
      outline,
      thickness: T,
      pockets: pk2,
      rim: (i) => i === 0,
      uvOuter: (p) => [uFront(p[0]), paintV(p[1])],
      uvInner: interiorUv,
      uvPocket: housingUv,
    });
    accAppend(shell, res.shell);
    accAppend(inner, res.inner);
  }
  // F2 過渡面板
  {
    const fr = frameFromProfile(1.35, 1.86);
    const res = buildPanel({
      frame: fr.frame,
      outline: [[-a, 0], [a, 0], [a, fr.L], [-a, fr.L]],
      thickness: T,
      rim: false,
      uvOuter: (p) => [uFront(p[0]), paintV(p[1])],
      uvInner: interiorUv,
    });
    accAppend(shell, res.shell);
    accAppend(inner, res.inner);
  }
  // F3 擋風面板：真貫穿開口
  {
    const fr = frameFromProfile(1.86, SH.yFrontTop);
    const holes = windshieldHoles(q);
    const bTopIn = (SH.yCeil - 1.86) / fr.frame.v[1];
    const res = buildPanel({
      frame: fr.frame,
      outline: [[-a, 0], [a, 0], [a, fr.L], [-a, fr.L]],
      innerOutline: [[-a, 0], [a, 0], [a, bTopIn], [-a, bTopIn]],
      holes,
      thickness: T,
      rim: false,
      uvOuter: (p) => [uFront(p[0]), paintV(p[1])],
      uvInner: interiorUv,
      uvReveal: rubberUv,
      walls: q.reveals,
    });
    accAppend(shell, res.shell);
    accAppend(inner, res.inner);
  }
  parts.FrontShell = shell;
  return { frontInner: inner };
}

/* ------------------------------------------------------------------ 轉角曲面 */
type CornerKind = 'FR' | 'FL' | 'RL' | 'RR';

/** 外表面位置 P(φ,y)：φ 0 = 側面、π/2 = 正面（前角）。 */
function frontCornerP(s: 1 | -1, phi: number, y: number): V3 {
  return [s * (xcFront + SH.Rf * Math.cos(phi)), y, zcFront(y) + SH.Rf * Math.sin(phi)];
}
function rearCornerP(s: 1 | -1, phi: number, y: number): V3 {
  return [s * (xcRear + SH.Rr * Math.cos(phi)), y, zcRear - SH.Rr * Math.sin(phi)];
}
const yTopFront = (phi: number): number => SH.yWall + (SH.yFrontTop - SH.yWall) * (phi / HALF_PI);

function outwardNormal(P: (phi: number, y: number) => V3, phi: number, y: number, dy: number, dphi: number, plan: V3): V3 {
  const e = 1e-4;
  const p0 = P(Math.max(0, phi - e), y);
  const p1 = P(Math.min(HALF_PI, phi + e), y);
  const q0 = P(phi, y);
  const q1 = P(phi, y + dy);
  const du = sub(p1, p0);
  const dv = sub(q1, q0);
  let n = norm(cross(du, dv));
  if (dot(n, plan) < 0) n = mul(n, -1);
  void dphi;
  return n;
}

function frontCorner(s: 1 | -1, q: Quality, parts: PartMap, outer: Acc, innerAcc: Acc, rim: Acc): void {
  const kind: CornerKind = s === 1 ? 'FR' : 'FL';
  const P = (phi: number, y: number): V3 => frontCornerP(s, phi, y);
  const planN = (phi: number): V3 => [s * Math.cos(phi), 0, Math.sin(phi)];
  const levels = [SH.yBot, 1.35, 1.86];
  const nu = q.cornerF;
  // 外表面：三段（段內連續法線），最上段上緣高度隨 φ 變化
  for (let k = 0; k < 3; k++) {
    const yA = levels[k]!;
    const yB = k < 2 ? levels[k + 1]! : null;
    const g = buildGrid({
      nu,
      nv: 1,
      pos: (i, j) => {
        const phi = (i / nu) * HALF_PI;
        const y = j === 0 ? yA : yB ?? yTopFront(phi);
        return P(phi, y);
      },
      nrm: (i, j) => {
        const phi = (i / nu) * HALF_PI;
        const yy = j === 0 ? yA : yB ?? yTopFront(phi);
        const base = j === 0 ? yA : yy - 0.01;
        return outwardNormal(P, phi, base, 0.01, 0, planN(phi));
      },
      uv: (i, _j, p) => [uCorner(kind, s === 1 ? i / nu : i / nu), paintV(p[1])],
    });
    accAppend(outer, g);
  }
  // 內表面：圓心不變、半徑縮 T（等於把外表面在水平面內平移 T，相鄰面板內面不會互相重疊）
  const innerPos = (phi: number, y: number): V3 => [s * (xcFront + (SH.Rf - T) * Math.cos(phi)), y, zcFront(y) + (SH.Rf - T) * Math.sin(phi)];
  if (q.interior) {
    const lv = [SH.yBot, 1.35, 1.86, SH.yCeil];
    for (let k = 0; k < 3; k++) {
      const g = buildGrid({
        nu,
        nv: 1,
        pos: (i, j) => innerPos((i / nu) * HALF_PI, lv[k + j]!),
        nrm: (i) => mul(planN((i / nu) * HALF_PI), -1),
        uv: (i, _j, p) => tileUV('interior', (zcFront(p[1]) + (SH.Rf - T) * (i / nu) * HALF_PI + 5.8) / TW('interior')[0], (p[1] - 0.3) / TW('interior')[1]),
      });
      accAppend(innerAcc, g);
    }
  }
  // 底緣側面（朝下）
  const bottom = buildGrid({
    nu,
    nv: 1,
    pos: (i, j) => {
      const phi = (i / nu) * HALF_PI;
      return j === 0 ? P(phi, SH.yBot) : innerPos(phi, SH.yBot);
    },
    nrm: () => [0, -1, 0],
    uv: (_i, _j, p) => skirtUv(p, [0, -1, 0]),
  });
  accAppend(rim, bottom);
  void parts;
}

function rearCorner(s: 1 | -1, q: Quality, outer: Acc, innerAcc: Acc, rim: Acc): void {
  const kind: CornerKind = s === 1 ? 'RR' : 'RL';
  const P = (phi: number, y: number): V3 => rearCornerP(s, phi, y);
  const planN = (phi: number): V3 => [s * Math.cos(phi), 0, -Math.sin(phi)];
  const nu = q.cornerR;
  const frac = (i: number): number => (s === 1 ? 1 - i / nu : i / nu);
  // 右後角：u 由後(frac=0)→右側(1.0)；φ=0 為側面 → i=0 對應 frac=1
  const g = buildGrid({
    nu,
    nv: 1,
    pos: (i, j) => P((i / nu) * HALF_PI, j === 0 ? SH.yBot : SH.yWall),
    nrm: (i) => planN((i / nu) * HALF_PI),
    uv: (i, _j, p) => [uCorner(kind, frac(i)), paintV(p[1])],
  });
  accAppend(outer, g);
  if (q.interior) {
    const ys = [SH.yBot, ...Y_NODES, SH.yCeil];
    const gi = buildGrid({
      nu,
      nv: ys.length - 1,
      pos: (i, j) => {
        const phi = (i / nu) * HALF_PI;
        const p = P(phi, ys[j]!);
        return sub(p, mul(planN(phi), T));
      },
      nrm: (i) => mul(planN((i / nu) * HALF_PI), -1),
      uv: (i, _j, p) => tileUV('interior', (zcRear - (SH.Rr - T) * (i / nu) * HALF_PI + 5.8) / TW('interior')[0], (p[1] - 0.3) / TW('interior')[1]),
    });
    accAppend(innerAcc, gi);
  }
  const bottom = buildGrid({
    nu,
    nv: 1,
    pos: (i, j) => {
      const phi = (i / nu) * HALF_PI;
      const p = P(phi, SH.yBot);
      return j === 0 ? p : sub(p, mul(planN(phi), T));
    },
    nrm: () => [0, -1, 0],
    uv: (_i, _j, p) => skirtUv(p, [0, -1, 0]),
  });
  accAppend(rim, bottom);
}

/* ------------------------------------------------------------------ 後面板 */
function rearPanel(q: Quality): { shell: Acc; inner: Acc } {
  const a = xcRear;
  const fr: Frame = { origin: [0, 0, SH.zRear], u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, -1] };
  const outline: V2[] = [[-a, SH.yBot], [a, SH.yBot], [a, SH.yWall], [-a, SH.yWall]];
  const inOutline: V2[] = [[-a, SH.yBot], [a, SH.yBot], [a, SH.yCeil], [-a, SH.yCeil]];
  const hole = ccw(roundedRect((REAR_WINDOW.x0 + REAR_WINDOW.x1) / 2, (REAR_WINDOW.y0 + REAR_WINDOW.y1) / 2, REAR_WINDOW.x1 - REAR_WINDOW.x0, REAR_WINDOW.y1 - REAR_WINDOW.y0, REAR_WINDOW.radius, Math.max(1, q.winSegs)));
  const pk = q.pockets
    ? Object.values(REAR_POCKETS).map((b) => ({ poly: ccw(roundedRect((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b[1] - b[0], b[3] - b[2], 0.05, 1)), depth: 0.05 }))
    : [];
  return buildPanel({
    frame: fr,
    outline,
    innerOutline: inOutline,
    holes: [hole],
    pockets: pk,
    thickness: T,
    rim: (i) => i === 0,
    uvOuter: (p) => [uRear(p[0]), paintV(p[1])],
    uvInner: interiorUv,
    uvPocket: housingUv,
    walls: q.reveals,
  });
}

/* ------------------------------------------------------------------ 車頂 */
interface Station {
  S: V3;
  C: V3;
  E: V3;
  n: V3; // 平面外向
  tan: V3;
  u: number;
  /** 前突頂蓋權重 0..1。 */
  k: number;
}

function roofStations(q: Quality): Station[] {
  const out: Station[] = [];
  const mk = (theta: number, center: (y: number) => V3, R: number, yTop: number, tauK: number, ell: number, u: number): void => {
    const n: V3 = [Math.cos(theta), 0, Math.sin(theta)];
    const c = center(yTop);
    const S: V3 = [c[0] + R * n[0], yTop, c[2] + R * n[2]];
    const tau = TAU * tauK;
    const dy = Math.cos(tau);
    const dh = Math.sin(tau);
    const d: V3 = [-n[0] * dh, dy, -n[2] * dh];
    const C = add(S, mul(d, (SH.yDeck - yTop) / dy));
    const E: V3 = [C[0] - n[0] * ell, SH.yDeck, C[2] - n[2] * ell];
    const kk = tauK * tauK * (3 - 2 * tauK);
    out.push({ S, C, E, n, tan: [-Math.sin(theta), 0, Math.cos(theta)], u, k: kk });
  };
  const ellS = SH.deckInsetSide;
  const ellR = SH.deckInsetRear;
  // 前轉角：甲板內縮需保留 ≥0.06 m 的圓角半徑（避免 E 曲線反折）
  const ellF = (w: number): number => {
    const lh = (SH.yDeck - (SH.yWall + (SH.yFrontTop - SH.yWall) * w)) * Math.tan(TAU * w);
    return Math.max(0.02, Math.min(ellS, SH.Rf - lh - 0.06));
  };
  // 0：右側後端
  mk(0, () => [xcRear, 0, zcRear], SH.Rr, SH.yWall, 0, ellS, 0);
  const nF = q.cornerF;
  const nR = q.cornerR;
  for (let i = 0; i <= nF; i++) {
    const w = i / nF;
    mk(w * HALF_PI, (y) => [xcFront, 0, zcFront(y)], SH.Rf, SH.yWall + (SH.yFrontTop - SH.yWall) * w, w, ellF(w), uCorner('FR', w));
  }
  for (let i = 0; i <= nF; i++) {
    const w = 1 - i / nF;
    mk(HALF_PI + (i / nF) * HALF_PI, (y) => [-xcFront, 0, zcFront(y)], SH.Rf, SH.yWall + (SH.yFrontTop - SH.yWall) * w, w, ellF(w), uCorner('FL', i / nF));
  }
  for (let i = 0; i <= nR; i++) {
    const w = i / nR;
    mk(Math.PI + w * HALF_PI, () => [-xcRear, 0, zcRear], SH.Rr, SH.yWall, 0, ellS + (ellR - ellS) * w, uCorner('RL', w));
  }
  for (let i = 0; i <= nR; i++) {
    const w = i / nR;
    const u = i === nR ? 1.0 : uCorner('RR', w);
    mk(1.5 * Math.PI + w * HALF_PI, () => [xcRear, 0, zcRear], SH.Rr, SH.yWall, 0, ellR + (ellS - ellR) * w, u);
  }
  return out;
}

function bez(S: V3, C: V3, E: V3, t: number): V3 {
  const a = (1 - t) * (1 - t);
  const b = 2 * t * (1 - t);
  const c = t * t;
  return [a * S[0] + b * C[0] + c * E[0], a * S[1] + b * C[1] + c * E[1], a * S[2] + b * C[2] + c * E[2]];
}
function bezD(S: V3, C: V3, E: V3, t: number): V3 {
  return add(mul(sub(C, S), 2 * (1 - t)), mul(sub(E, C), 2 * t));
}

function roofParts(q: Quality): { strip: Acc; deck: Acc; ceiling: Acc; stations: Station[] } {
  const st = roofStations(q);
  const strip = newAcc();
  // 前突頂蓋（visor）關鍵點：相對 S 的外向水平量 h 與絕對高度 y（k=1）；k=0 時退回 Bezier 圓角屋緣
  const VIS: [number, number][] = [[0, 0], [0.541, 2.785], [0.611, 2.895], [0.493, 2.979], [0.193, 3.0]];
  const NR = 6;
  const visPts = (s: Station): V3[] => {
    const pts: V3[] = VIS.map(([h, y], r) => (r === 0 ? s.S : ([s.S[0], y, s.S[2] + h] as V3)));
    pts.push([(pts[4]![0] + s.E[0]) / 2, 3.0, (pts[4]![2] + s.E[2]) / 2], s.E);
    return pts;
  };
  const visN = (s: Station): V3[] => {
    const P = visPts(s);
    const seg = (a: number): V3 => {
      const dh = P[a + 1]![2] - P[a]![2];
      const dy = P[a + 1]![1] - P[a]![1];
      const l = Math.hypot(dh, dy) || 1;
      return [0, -dh / l, dy / l];
    };
    const n = [seg(0), seg(1), seg(2), seg(3), seg(4), seg(5)];
    const avg = (x: V3, y: V3): V3 => norm(add(x, y));
    return [n[0]!, n[1]!, n[1]!, avg(n[2]!, n[3]!), n[4]!, n[4]!, n[5]!];
  };
  const groups: number[][] = [[0, 1], [1, 2], [2, 3, 4], [4, 5, 6]];
  const cache = st.map((s) => ({ P: visPts(s), N: visN(s) }));
  const rowPos = (i: number, r: number): V3 => {
    const s = st[i]!;
    const b = bez(s.S, s.C, s.E, r / NR);
    const v = cache[i]!.P[r]!;
    return [b[0] + (v[0] - b[0]) * s.k, b[1] + (v[1] - b[1]) * s.k, b[2] + (v[2] - b[2]) * s.k];
  };
  const arcL: number[][] = st.map((_s, i) => {
    const L = [0];
    for (let r = 1; r <= NR; r++) L.push(L[r - 1]! + Math.hypot(...(sub(rowPos(i, r), rowPos(i, r - 1)) as [number, number, number])));
    return L;
  });
  const rowNrm = (i: number, r: number): V3 => {
    const s = st[i]!;
    const d = bezD(s.S, s.C, s.E, r / NR);
    let bn = norm(cross(d, s.tan));
    if (dot(bn, [s.n[0], 1, s.n[2]]) < 0) bn = mul(bn, -1);
    return norm(add(mul(bn, 1 - s.k), mul(cache[i]!.N[r]!, s.k)));
  };
  for (const g of groups) {
    accAppend(
      strip,
      buildGrid({
        nu: st.length - 1,
        nv: g.length - 1,
        pos: (i, j) => rowPos(i, g[j]!),
        nrm: (i, j) => rowNrm(i, g[j]!),
        uv: (i, j) => {
          // v = paintV(S.y) + 沿剖面弧長 / TOTAL：每公尺 UV 增量與 u 相同 → 密度恆定（垂直段仍等於 paintV(y)，條紋位置不變）
          const s = st[i]!;
          return [s.u, Math.min(ATLAS.paintV1 - 0.002, paintV(s.S[1]) + arcL[i]![g[j]!]! / TOTAL)];
        },
      }),
    );
  }
  // 車頂甲板（含梯口貫穿）：外輪廓 = 各站 E 點（x,z）
  const outline = ccw(st.slice(0, -1).map((s) => [s.E[0], s.E[2]] as V2));
  const hatch = ccw(roundedRect((ROOF_HATCH.x0 + ROOF_HATCH.x1) / 2, (ROOF_HATCH.z0 + ROOF_HATCH.z1) / 2, ROOF_HATCH.x1 - ROOF_HATCH.x0, ROOF_HATCH.z1 - ROOF_HATCH.z0, ROOF_HATCH.radius, Math.max(1, q.winSegs)));
  const fr: Frame = { origin: [0, SH.yDeck, 0], u: [1, 0, 0], v: [0, 0, 1], normal: [0, 1, 0] };
  const roofThick = SH.yDeck - SH.yCeil;
  const deckRes = buildPanel({
    frame: fr,
    outline,
    holes: [hatch],
    thickness: roofThick,
    rim: false,
    uvOuter: roofUv,
    uvReveal: roofUv,
    walls: q.reveals,
  });
  // 天花板（朝下）。外輪廓＝內角曲面上緣（y=2.70）
  const ceiling = newAcc();
  if (q.interior) {
    const cf: Frame = { origin: [0, SH.yCeil, 0], u: [1, 0, 0], v: [0, 0, 1], normal: [0, -1, 0] };
    const co = ceilingOutline(q);
    accAppend(ceiling, buildFlatPoly(cf, co, [hatch], 0, 1, tileFn('interior', (p) => (p[2] + 5.8) / TW('interior')[0], (p) => (p[0] + 1.4) / TW('interior')[1])));
  }
  return { strip, deck: deckRes.shell, ceiling, stations: st };
}

/** 內部平面輪廓（x,z）：在高度 y 處，沿右後角→右前角→左前角→左後角（CCW）。 */
function interiorPlan(q: Quality, y: number): V2[] {
  const pts: V2[] = [];
  const nF = q.cornerF;
  const nR = q.cornerR;
  const rf = SH.Rf - T;
  const rr = SH.Rr - T;
  for (let i = 0; i <= nR; i++) {
    const phi = ((nR - i) / nR) * HALF_PI;
    pts.push([xcRear + rr * Math.cos(phi), zcRear - rr * Math.sin(phi)]);
  }
  for (let i = 0; i <= nF; i++) {
    const phi = (i / nF) * HALF_PI;
    pts.push([xcFront + rf * Math.cos(phi), zcFront(y) + rf * Math.sin(phi)]);
  }
  for (let i = 0; i <= nF; i++) {
    const phi = HALF_PI - (i / nF) * HALF_PI;
    pts.push([-(xcFront + rf * Math.cos(phi)), zcFront(y) + rf * Math.sin(phi)]);
  }
  for (let i = 0; i <= nR; i++) {
    const phi = (i / nR) * HALF_PI;
    pts.push([-(xcRear + rr * Math.cos(phi)), zcRear - rr * Math.sin(phi)]);
  }
  return ccw(pts);
}
const ceilingOutline = (q: Quality): V2[] => interiorPlan(q, SH.yCeil);

/* ------------------------------------------------------------------ 地板 / 輪拱槽 */
const TUB_R_OUT = ARCH.r + ARCH.tubWall;
const TUB_BW = Math.sqrt(TUB_R_OUT * TUB_R_OUT - (D.floorHeight - ARCH.centerY) ** 2);

function floorAndTubs(q: Quality, parts: PartMap): void {
  const nF = q.cornerF;
  const nR = q.cornerR;
  const xin = T;
  const tubX = (z: number): number => (z > 0 ? ARCH.tubInnerX.front : ARCH.tubInnerX.rear) - ARCH.tubWall;
  const W = SH.halfW - xin;
  const base = interiorPlan(q, D.floorHeight); // CCW：右後→右前→左前→左後
  const nRr = q.cornerR + 1;
  const nFf = q.cornerF + 1;
  const pb = new PB();
  const notches = [ARCH_Z.rear, ARCH_Z.front];
  // base 的點順序：[右後角 nRr][右前角 nFf][左前角 nFf][左後角 nRr]（ccw() 未改變順序，因為已是 CCW）
  for (let i = 0; i < nRr; i++) pb.add(base[i]!, false);
  for (const zc of notches) {
    pb.add([W, zc - TUB_BW], true);
    pb.add([tubX(zc), zc - TUB_BW], false);
    pb.add([tubX(zc), zc + TUB_BW], true);
    pb.add([W, zc + TUB_BW], false);
  }
  for (let i = nRr; i < nRr + 2 * nFf; i++) pb.add(base[i]!, false);
  for (const zc of [...notches].reverse()) {
    pb.add([-W, zc + TUB_BW], true);
    pb.add([-tubX(zc), zc + TUB_BW], false);
    pb.add([-tubX(zc), zc - TUB_BW], true);
    pb.add([-W, zc - TUB_BW], false);
  }
  for (let i = nRr + 2 * nFf; i < base.length; i++) pb.add(base[i]!, false);
  const pts = pb.pts;
  const fixed = pb.rim;
  const fr: Frame = { origin: [0, D.floorHeight, 0], u: [1, 0, 0], v: [0, 0, 1], normal: [0, 1, 0] };
  const res = buildPanel({
    frame: fr,
    outline: pts,
    thickness: FLOOR.thick,
    rim: (i) => fixed[i] === true,
    uvOuter: floorUv,
    uvInner: rubberUv,
    uvReveal: rubberUv,
  });
  const floorAcc = newAcc();
  accAppend(floorAcc, res.shell);
  accAppend(floorAcc, res.inner);
  parts.FloorShell = floorAcc;

  // 輪拱槽
  const plateTarget: Record<string, boolean> = {};
  const mkTub = (side: Side, front: boolean): Acc => {
    const s = sgn(side);
    const zc = front ? ARCH_Z.front : ARCH_Z.rear;
    const xi = front ? ARCH.tubInnerX.front : ARCH.tubInnerX.rear;
    const acc = newAcc();
    const nSeg = q.archSegs;
    const angI = archAngles(nSeg, ARCH.r);
    const angO = archAngles(nSeg, TUB_R_OUT);
    const xo = s * W;
    const x1 = s * xi;
    const arcPos = (r: number, a: number, x: number): V3 => [x, ARCH.centerY + r * Math.sin(a), zc + r * Math.cos(a)];
    // 內面（朝輪軸）
    accAppend(
      acc,
      buildGrid({
        nu: nSeg,
        nv: 1,
        pos: (i, j) => arcPos(ARCH.r, angI[i]!, j === 0 ? xo : x1),
        nrm: (i) => [0, -Math.sin(angI[i]!), -Math.cos(angI[i]!)],
        uv: (i, _j, p) => rubberUv(p, [0, -Math.sin(angI[i]!), -Math.cos(angI[i]!)]),
      }),
    );
    // 外面（朝車廂）
    accAppend(
      acc,
      buildGrid({
        nu: nSeg,
        nv: 1,
        pos: (i, j) => arcPos(TUB_R_OUT, angO[i]!, j === 0 ? xo : x1),
        nrm: (i) => [0, Math.sin(angO[i]!), Math.cos(angO[i]!)],
        uv: (i, _j, p) => interiorUv(p, [0, Math.sin(angO[i]!), Math.cos(angO[i]!)]),
      }),
    );
    // 底環（y=0.65，朝下）兩端
    for (const end of [0, nSeg]) {
      accAppend(
        acc,
        buildGrid({
          nu: 1,
          nv: 1,
          pos: (i, j) => {
            const xx = i === 0 ? xo : x1;
            const r = j === 0 ? ARCH.r : TUB_R_OUT;
            const a = j === 0 ? angI[end]! : angO[end]!;
            return arcPos(r, a, xx);
          },
          nrm: () => [0, -1, 0],
          uv: (_i, _j, p) => rubberUv(p, [0, -1, 0]),
        }),
      );
    }
    // 內側板（半圓盤，下延至地板底 0.53）
    const plate: V2[] = [];
    const ang = angO;
    for (let k = 0; k <= nSeg; k++) plate.push([zc + TUB_R_OUT * Math.cos(ang[nSeg - k]!), ARCH.centerY + TUB_R_OUT * Math.sin(ang[nSeg - k]!)]);
    plate.push([zc - TUB_BW, SH.yFloorBottom]);
    plate.push([zc + TUB_BW, SH.yFloorBottom]);
    // 板的輪廓需 CCW（z,y）：弧由右至左已是 CCW
    const pf: Frame = { origin: [x1, 0, 0], u: [0, 0, 1], v: [0, 1, 0], normal: [s, 0, 0] };
    const pr = buildPanel({
      frame: pf,
      outline: plate,
      thickness: ARCH.tubWall,
      rim: (i) => i < nSeg || i === nSeg + 1,
      uvOuter: rubberUv,
      uvInner: interiorUv,
      uvReveal: rubberUv,
    });
    // 內側板歸入 FloorShell（結構件）：與拱槽曲面的交會成為跨零件 T 接縫，各零件自身為流形
    const pa = (parts[`__plates_${side}`] ??= newAcc());
    void floorAcc;
    plateTarget[side] = true;
    accAppend(pa, pr.shell);
    accAppend(pa, pr.inner);
    return acc;
  };
  if (q.interior) {
    parts.FrontWheelArch_L = mkTub('L', true);
    parts.FrontWheelArch_R = mkTub('R', true);
    parts.RearWheelArch_L = mkTub('L', false);
    parts.RearWheelArch_R = mkTub('R', false);
  }
}

/* ------------------------------------------------------------------ 裙板 */
function skirts(side: Side, parts: PartMap): void {
  const s = sgn(side);
  const acc = newAcc();
  const w = SH.skirtOut + T;
  const zr = ARCH.chord;
  const segs: [number, number][] = [
    [zcRear, ARCH_Z.rear - zr],
    [ARCH_Z.rear + zr, ARCH_Z.front - zr],
    [ARCH_Z.front + zr, zcFront(SH.yBot)],
  ];
  for (const [z0, z1] of segs) {
    const res = buildPanel({
      frame: { origin: [s * (SH.halfW + SH.skirtOut), 0, 0], u: [0, 0, 1], v: [0, 1, 0], normal: [s, 0, 0] },
      outline: [[z0, SH.yBot], [z1, SH.yBot], [z1, SH.ySkirtTop], [z0, SH.ySkirtTop]],
      thickness: w,
      rim: true,
      uvOuter: skirtUv,
      uvInner: skirtUv,
      uvReveal: skirtUv,
    });
    accAppend(acc, res.shell);
    accAppend(acc, res.inner);
  }
  parts[`LowerSkirt_${side}`] = acc;
}

/* ------------------------------------------------------------------ 窗框 / 門框 / 飾條 */
function frames(q: Quality, parts: PartMap, frontFrame: { frame: Frame; holes: V2[][] }): void {
  const win = newAcc();
  const door = newAcc();
  const bezel = 0.045;
  const prot = SH.trim;
  const inProt = 0.015;
  for (const w of SIDE_WINDOWS) {
    const s = sgn(w.side as Side);
    const hole = windowHole(w, q);
    const outer = ccw(roundPoly(offsetPoly(ccw(w.poly), bezel), w.radius + bezel, Math.max(1, q.winSegs)));
    const ro = buildPanel({
      frame: sideFrame(w.side as Side, s * (SH.halfW + prot)),
      outline: outer,
      holes: [hole],
      thickness: prot,
      rim: true,
      uvOuter: rubberUv,
      uvInner: rubberUv,
      uvReveal: rubberUv,
    });
    accAppend(win, ro.shell);
    const inner = ccw(roundPoly(offsetPoly(ccw(w.poly), 0.04), w.radius + 0.04, Math.max(1, q.winSegs)));
    const ri = buildPanel({
      frame: sideFrame(w.side as Side, s * (SH.halfW - T - inProt)),
      outline: inner,
      holes: [hole],
      thickness: inProt,
      rim: true,
      uvOuter: (p, n) => interiorUv(p, n),
      uvInner: interiorUv,
      uvReveal: interiorUv,
    });
    // 內側框：法線朝車內
    const flip = buildPanel({
      frame: { ...sideFrame(w.side as Side, s * (SH.halfW - T - inProt)), normal: [-s, 0, 0] },
      outline: inner,
      holes: [hole],
      thickness: inProt,
      rim: true,
      uvOuter: (p, n) => interiorUv(p, n),
      uvReveal: interiorUv,
    });
    void ri;
    accAppend(win, flip.shell);
  }
  // 擋風 + 後窗
  {
    const f = frontFrame;
    for (const hole of f.holes) {
      const outer = ccw(offsetPoly(hole.length === 4 ? hole : ccwRectOf(hole), bezel));
      const ro = buildPanel({
        frame: { ...f.frame, origin: add(f.frame.origin, [0, 0, prot / f.frame.normal[2]]) },
        outline: ccw(roundPoly(outer, WINDSHIELD.radius + bezel, Math.max(1, q.winSegs))),
        holes: [hole],
        thickness: prot / f.frame.normal[2],
        rim: true,
        uvOuter: rubberUv,
        uvReveal: rubberUv,
      });
      accAppend(win, ro.shell);
    }
    const rw = REAR_WINDOW;
    const rwHole = ccw(roundedRect((rw.x0 + rw.x1) / 2, (rw.y0 + rw.y1) / 2, rw.x1 - rw.x0, rw.y1 - rw.y0, rw.radius, Math.max(1, q.winSegs)));
    const rwOuter = ccw(roundedRect((rw.x0 + rw.x1) / 2, (rw.y0 + rw.y1) / 2, rw.x1 - rw.x0 + 2 * bezel, rw.y1 - rw.y0 + 2 * bezel, rw.radius + bezel, Math.max(1, q.winSegs)));
    const rr = buildPanel({
      frame: { origin: [0, 0, SH.zRear - prot], u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, -1] },
      outline: rwOuter,
      holes: [rwHole],
      thickness: prot,
      rim: true,
      uvOuter: rubberUv,
      uvReveal: rubberUv,
    });
    accAppend(win, rr.shell);
    const rwIn = ccw(roundedRect((rw.x0 + rw.x1) / 2, (rw.y0 + rw.y1) / 2, rw.x1 - rw.x0 + 2 * 0.04, rw.y1 - rw.y0 + 2 * 0.04, rw.radius + 0.04, Math.max(1, q.winSegs)));
    const rri = buildPanel({
      frame: { origin: [0, 0, SH.zRear + T + inProt], u: [1, 0, 0], v: [0, 1, 0], normal: [0, 0, 1] },
      outline: rwIn,
      holes: [rwHole],
      thickness: inProt,
      rim: true,
      uvOuter: interiorUv,
      uvReveal: interiorUv,
    });
    accAppend(win, rri.shell);
  }
  // 車門框（U 形，底部坐在門檻）
  {
    const f = 0.06;
    const r = DOOR.radius;
    const segs = Math.max(1, q.winSegs);
    const ring = (ext: number, rad: number): V2[] => {
      const z0 = DOOR.z0 - ext;
      const z1 = DOOR.z1 + ext;
      const y1 = DOOR.y1 + ext;
      const pts: V2[] = [[z0, DOOR.y0]];
      pts.push(...arcPts(z0 + rad, y1 - rad, rad, Math.PI, Math.PI / 2, segs));
      pts.push(...arcPts(z1 - rad, y1 - rad, rad, Math.PI / 2, 0, segs));
      pts.push([z1, DOOR.y0]);
      return pts;
    };
    const outerP = ring(f, r + f);
    const innerP = ring(0, r);
    const poly = ccw([...outerP, ...[...innerP].reverse()]);
    // 底邊（兩條，位於 y=0.65 的邊）不生成側面
    const bottomEdge = (i: number): boolean => {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      return !(Math.abs(a[1] - DOOR.y0) < 1e-9 && Math.abs(b[1] - DOOR.y0) < 1e-9);
    };
    const ro = buildPanel({
      frame: sideFrame('R', SH.halfW + prot),
      outline: poly,
      thickness: prot,
      rim: bottomEdge,
      uvOuter: rubberUv,
      uvInner: rubberUv,
      uvReveal: rubberUv,
    });
    accAppend(door, ro.shell);
    const ri = buildPanel({
      frame: { ...sideFrame('R', SH.halfW - T - inProt), normal: [-1, 0, 0] },
      outline: ccw([...ring(0.05, r + 0.05), ...[...innerP].reverse()]),
      thickness: inProt,
      rim: (i) => {
        const pp = ccw([...ring(0.05, r + 0.05), ...[...innerP].reverse()]);
        const a = pp[i]!;
        const b = pp[(i + 1) % pp.length]!;
        return !(Math.abs(a[1] - DOOR.y0) < 1e-9 && Math.abs(b[1] - DOOR.y0) < 1e-9);
      },
      uvOuter: interiorUv,
      uvReveal: interiorUv,
    });
    accAppend(door, ri.shell);
  }
  parts.WindowFrames = win;
  parts.DoorFrames = door;
}

function ccwRectOf(p: V2[]): V2[] {
  // 取 p 的外接矩形（CCW）。
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const q of p) {
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
  }
  return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
}

function trim(q: Quality, parts: PartMap): void {
  const acc = newAcc();
  const prot = SH.trim;
  for (const side of ['L', 'R'] as Side[]) {
    const s = sgn(side);
    // 輪拱飾邊
    for (const zc of [ARCH_Z.rear, ARCH_Z.front]) {
      const fl = ARCH.flare;
      const rO = ARCH.r + fl;
      const a0 = Math.asin((D.floorHeight - ARCH.centerY) / rO);
      const nSeg = q.archSegs;
      const outerA: V2[] = [];
      for (let k = 0; k <= nSeg; k++) {
        const a = a0 + (k * (Math.PI - 2 * a0)) / nSeg;
        outerA.push([zc + rO * Math.cos(a), ARCH.centerY + rO * Math.sin(a)]);
      }
      const innerA = archAngles(nSeg, ARCH.r).map((a) => archPoint(zc, ARCH.r, a));
      // CCW：外弧由右端到左端（a0→π-a0），再沿 y=0.65 到內弧左端，內弧由左到右（z 遞增），回到起點
      const poly: V2[] = [...outerA, ...innerA];
      const rim = (i: number): boolean => i !== nSeg && i !== poly.length - 1;
      const res = buildPanel({
        frame: sideFrame(side, s * (SH.halfW + prot)),
        outline: poly,
        thickness: prot,
        rim,
        uvOuter: rubberUv,
        uvInner: rubberUv,
        uvReveal: rubberUv,
      });
      accAppend(acc, res.shell);
    }
  }
  parts.BodyTrim = acc;
}

/* ------------------------------------------------------------------ 總成 */
export interface BodyGeometryResult {
  parts: PartMap;
  openings: { windshieldHoles: V2[][] };
}

export function buildBodyParts(q: Quality = QUALITY.LOD0): BodyGeometryResult {
  const parts: PartMap = {};
  buildSide('L', q, parts);
  buildSide('R', q, parts);
  const { frontInner } = frontPanels(q, parts);
  const rp = rearPanel(q);

  const frontOuter = parts.FrontShell!;
  const frontInnerAcc = newAcc();
  accAppend(frontInnerAcc, frontInner);
  const rearOuter = newAcc();
  accAppend(rearOuter, rp.shell);
  const rearInnerAcc = newAcc();
  accAppend(rearInnerAcc, rp.inner);
  const rimF = newAcc();
  const rimR = newAcc();
  frontCorner(1, q, parts, frontOuter, frontInnerAcc, rimF);
  frontCorner(-1, q, parts, frontOuter, frontInnerAcc, rimF);
  rearCorner(1, q, rearOuter, rearInnerAcc, rimR);
  rearCorner(-1, q, rearOuter, rearInnerAcc, rimR);
  accAppend(frontOuter, rimF);
  accAppend(rearOuter, rimR);
  parts.FrontShell = frontOuter;
  parts.RearShell = rearOuter;
  if (q.interior) {
    parts.InteriorWall_Front = frontInnerAcc;
    parts.InteriorWall_Rear = rearInnerAcc;
  }

  const roof = roofParts(q);
  const roofAcc = newAcc();
  accAppend(roofAcc, roof.strip);
  accAppend(roofAcc, roof.deck);
  parts.RoofShell = roofAcc;
  if (q.interior) parts.InteriorCeiling = roof.ceiling;

  floorAndTubs(q, parts);
  skirts('L', parts);
  skirts('R', parts);
  // 輪拱內側板：獨立於地板/拱槽曲面，併入裙板節點（結構件，各 mesh 自身為流形）
  for (const sd of ['L', 'R'] as const) {
    const pl = parts[`__plates_${sd}`];
    if (pl) { accAppend(parts[`LowerSkirt_${sd}`]!, pl); delete parts[`__plates_${sd}`]; }
  }

  const f3 = frameFromProfile(1.86, SH.yFrontTop);
  const wsHoles = windshieldHoles(q);
  if (q.frames) frames(q, parts, { frame: f3.frame, holes: wsHoles });
  if (q.trim) trim(q, parts);
  void len;
  void frontDepth;
  warpParts(parts, q.name !== 'LOD2');
  return { parts, openings: { windshieldHoles: wsHoles } };
}
