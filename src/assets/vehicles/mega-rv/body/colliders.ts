/**
 * 簡化複合碰撞代理（定向方塊）。不使用單一實心方塊封閉車廂；車門、梯口、走道皆留空。
 * 未安裝物理引擎：只交付描述資料與 Three 除錯網格（ColliderDebug）。
 */
import * as THREE from 'three';
import { VEHICLE_DIMENSIONS as D } from '../VehicleDimensions.ts';
import { ARCH, ARCH_Z, DOOR, ROOF_HATCH, SH, TAU, xcFront, xcRear, zFrontAt, zcFront, zcRear } from './layout.ts';

export interface ColliderSpec {
  id: string;
  name: string;
  purpose: 'front-body' | 'rear-body' | 'side-wall' | 'floor' | 'roof-deck' | 'ceiling' | 'wheel-tub';
  type: 'box';
  center: [number, number, number];
  halfExtents: [number, number, number];
  /** 繞 X/Y 軸旋轉的四元數 [x,y,z,w]。 */
  quaternion: [number, number, number, number];
  walkable: boolean;
}

const IDQ: [number, number, number, number] = [0, 0, 0, 1];
const out: ColliderSpec[] = [];
function box(name: string, purpose: ColliderSpec['purpose'], min: [number, number, number], max: [number, number, number], walkable = false, q = IDQ): void {
  out.push({
    id: `MRV-COL-${String(out.length + 1).padStart(2, '0')}`,
    name,
    purpose,
    type: 'box',
    center: [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2],
    halfExtents: [(max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2],
    quaternion: q,
    walkable,
  });
}
const quatAxis = (axis: 'x' | 'y', ang: number): [number, number, number, number] =>
  axis === 'x' ? [Math.sin(ang / 2), 0, 0, Math.cos(ang / 2)] : [0, Math.sin(ang / 2), 0, Math.cos(ang / 2)];

const wallT = 0.1;
const xi = SH.halfW - SH.wall; // 1.31
const zWallF = 5.0;
const zWallR = zcRear;

// 地板（車廂內可走）
box('Floor', 'floor', [-xi, 0.53, -5.675], [xi, D.floorHeight, 5.675], true);
// 左右側壁（右側於門洞處斷開，門楣保留）
box('Wall_L', 'side-wall', [-SH.halfW, D.floorHeight, zWallR], [-SH.halfW + wallT, SH.yWall, zWallF]);
box('Wall_R_Rear', 'side-wall', [SH.halfW - wallT, D.floorHeight, zWallR], [SH.halfW, SH.yWall, DOOR.z0]);
box('Wall_R_Front', 'side-wall', [SH.halfW - wallT, D.floorHeight, DOOR.z1], [SH.halfW, SH.yWall, zWallF]);
box('Wall_R_DoorHeader', 'side-wall', [SH.halfW - wallT, DOOR.y1, DOOR.z0], [SH.halfW, SH.yWall, DOOR.z1]);
// 前車身：下段垂直牆＋擋風斜牆＋兩個轉角
box('FrontBody_Lower', 'front-body', [-xcFront, D.floorHeight, SH.zFront - 0.12], [xcFront, 1.35, SH.zFront]);
{
  const y0 = 1.86;
  const y1 = SH.yFrontTop;
  const z0 = zFrontAt(y0);
  const z1 = zFrontAt(y1);
  const mid: [number, number, number] = [0, (y0 + y1) / 2, (z0 + z1) / 2 - 0.05];
  const ang = Math.atan2(z0 - z1, y1 - y0); // 繞 X 軸的後傾角
  const half: [number, number, number] = [xcFront, Math.hypot(y1 - y0, z0 - z1) / 2, 0.08];
  out.push({
    id: `MRV-COL-${String(out.length + 1).padStart(2, '0')}`,
    name: 'FrontBody_Windshield',
    purpose: 'front-body',
    type: 'box',
    center: mid,
    halfExtents: half,
    quaternion: quatAxis('x', -ang),
    walkable: false,
  });
  void TAU;
}
box('FrontBody_Transition', 'front-body', [-xcFront, 1.35, zFrontAt(1.86) - 0.12], [xcFront, 1.86, zFrontAt(1.86)]);
// 前轉角：以圓角弦（45°）近似，分三段高度（下段垂直、過渡、擋風後傾），弦在圓弧內側，外凸量 ≤0（不超出外殼）
for (const s of [-1, 1] as const) {
  const bands: [number, number][] = [[D.floorHeight, 1.35], [1.35, 1.86], [1.86, 2.07], [2.07, 2.28], [2.28, 2.49], [2.49, 2.7]];
  bands.forEach(([y0, y1], i) => {
    const ym = (y0 + y1) / 2;
    const zc = zcFront(y1); // 取帶頂的圓心（斜面處最靠後）→ 方塊完全位於外殼內
    const R = SH.Rf;
    const mx = s * (xcFront + R * (1 - Math.SQRT1_2) + 0.5 * R * Math.SQRT1_2 * 0 + R * Math.SQRT1_2 * 0.5 * 0);
    void mx;
    const cx = s * (xcFront + R / 2);
    const cz = zc + R / 2;
    out.push({
      id: `MRV-COL-${String(out.length + 1).padStart(2, '0')}`,
      name: `FrontCorner_${s === -1 ? 'L' : 'R'}_${i + 1}`,
      purpose: 'front-body',
      type: 'box',
      center: [cx - s * 0.04 * Math.SQRT1_2, ym, cz - 0.04 * Math.SQRT1_2],
      halfExtents: [(R * Math.SQRT2) / 2, (y1 - y0) / 2, 0.04],
      quaternion: quatAxis('y', (s * Math.PI) / 4),
      walkable: false,
    });
  });
}
// 後車身
box('RearBody', 'rear-body', [-xcRear, D.floorHeight, SH.zRear], [xcRear, SH.yWall, SH.zRear + 0.12]);
for (const s of [-1, 1] as const) {
  const R = SH.Rr;
  out.push({
    id: `MRV-COL-${String(out.length + 1).padStart(2, '0')}`,
    name: `RearCorner_${s === -1 ? 'L' : 'R'}`,
    purpose: 'rear-body',
    type: 'box',
    center: [s * (xcRear + R / 2) - s * 0.04 * Math.SQRT1_2, (D.floorHeight + 2.7) / 2, zcRear - R / 2 + 0.04 * Math.SQRT1_2],
    halfExtents: [(R * Math.SQRT2) / 2, (2.7 - D.floorHeight) / 2, 0.04],
    quaternion: quatAxis('y', (-s * Math.PI) / 4),
    walkable: false,
  });
}
// 輪拱槽
for (const side of [-1, 1] as const) {
  for (const [key, zc] of [['Front', ARCH_Z.front], ['Rear', ARCH_Z.rear]] as const) {
    const xin = key === 'Front' ? ARCH.tubInnerX.front : ARCH.tubInnerX.rear;
    const x0 = Math.min(side * xin, side * xi);
    const x1 = Math.max(side * xin, side * xi);
    box(`WheelTub_${key}_${side === -1 ? 'L' : 'R'}`, 'wheel-tub', [x0 - (side === -1 ? 0.04 : 0), D.floorHeight, zc - 0.7], [x1 + (side === 1 ? 0.04 : 0), ARCH.centerY + ARCH.r + ARCH.tubWall, zc + 0.7]);
  }
}
// 天花板（y 2.70–2.74）與車頂甲板（2.74–3.00），皆於梯口處斷開
const deckX = 1.12;
const dzF = 4.5;
const dzR = -5.3;
const H = ROOF_HATCH;
function slab(prefix: string, purpose: ColliderSpec['purpose'], y0: number, y1: number, walkable: boolean): void {
  box(`${prefix}_Rear`, purpose, [-deckX, y0, dzR], [deckX, y1, H.z0], walkable);
  box(`${prefix}_Front`, purpose, [-deckX, y0, H.z1], [deckX, y1, dzF], walkable);
  box(`${prefix}_BesideHatchRight`, purpose, [H.x1, y0, H.z0], [deckX, y1, H.z1], walkable);
  box(`${prefix}_BesideHatchLeft`, purpose, [-deckX, y0, H.z0], [H.x0, y1, H.z1], walkable);
}
slab('Ceiling', 'ceiling', SH.yCeil, SH.yCeil + 0.04, false);
slab('RoofDeck', 'roof-deck', SH.yCeil + 0.04, SH.yDeck, true);

export const COLLIDER_SPECS: readonly ColliderSpec[] = Object.freeze(out);

export function buildColliderGroup(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'Colliders';
  const mat = new THREE.LineBasicMaterial({ color: 0x35e06b });
  const geoCache = new Map<string, THREE.EdgesGeometry>();
  for (const c of COLLIDER_SPECS) {
    const key = c.halfExtents.join(',');
    let eg = geoCache.get(key);
    if (!eg) {
      const bg = new THREE.BoxGeometry(c.halfExtents[0] * 2, c.halfExtents[1] * 2, c.halfExtents[2] * 2);
      eg = new THREE.EdgesGeometry(bg);
      bg.dispose();
      geoCache.set(key, eg);
    }
    const ls = new THREE.LineSegments(eg, mat);
    ls.name = `Collider_${c.name}`;
    ls.position.set(...c.center);
    ls.quaternion.set(...c.quaternion);
    ls.userData = { colliderId: c.id, purpose: c.purpose };
    g.add(ls);
  }
  g.userData.dispose = () => {
    for (const eg of geoCache.values()) eg.dispose();
    mat.dispose();
  };
  g.visible = false;
  return g;
}
