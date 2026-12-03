/**
 * ASSET_001 — MEGA-RV BODY SHELL 公開介面。
 * createMegaRVBody() 回傳完整資產；所有程序化生成使用固定 seed，結果可重現。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MEGA_RV_ASSET_ID, MEGA_RV_ASSET_VERSION, MEGA_RV_SEED, VEHICLE_DIMENSIONS } from '../VehicleDimensions.ts';
import { MOUNT_SPECS } from '../VehicleMountPoints.ts';
import { QUALITY, buildBodyParts, type Quality } from './bodyGeometry.ts';
import { accToGeometry } from './geomKit.ts';
import { createBodyMaterials, type BodyMaterials } from './materials.ts';
import { createBodyTextures, type BodyTextures } from './textures.ts';
import { COLLIDER_SPECS, buildColliderGroup } from './colliders.ts';
import { createBodyMountPoints, createMountDebug } from './mountPoints.ts';
import { ARCH_Z, ARCH, SH } from './layout.ts';

export { createBodyTextures } from './textures.ts';
export { createBodyMaterials } from './materials.ts';
export { createBodyMountPoints } from './mountPoints.ts';
export { COLLIDER_SPECS } from './colliders.ts';
export { MEGA_RV_ASSET_ID, MEGA_RV_ASSET_VERSION, MEGA_RV_SEED };

/** Body 底下的節點順序（固定名稱）。 */
export const BODY_NODE_NAMES = [
  'FrontShell', 'RearShell', 'LeftShell', 'RightShell', 'RoofShell', 'FloorShell',
  'FrontWheelArch_L', 'FrontWheelArch_R', 'RearWheelArch_L', 'RearWheelArch_R',
  'LowerSkirt_L', 'LowerSkirt_R', 'InteriorWall_L', 'InteriorWall_R', 'InteriorWall_Front', 'InteriorWall_Rear',
  'InteriorCeiling', 'WindowFrames', 'DoorFrames', 'BodyTrim',
] as const;

export type LodName = 'LOD0' | 'LOD1' | 'LOD2';
export const LOD_DISTANCES: Record<LodName, number> = { LOD0: 0, LOD1: 40, LOD2: 100 };
export const LOD_BUDGETS: Record<LodName, number> = { LOD0: 6000, LOD1: 3000, LOD2: 800 };

export function createBodyGeometry(q: Quality = QUALITY.LOD0): Record<string, THREE.BufferGeometry> {
  const { parts } = buildBodyParts(q);
  const out: Record<string, THREE.BufferGeometry> = {};
  for (const [k, a] of Object.entries(parts)) out[k] = accToGeometry(a);
  return out;
}

export interface WheelDebug {
  group: THREE.Group;
  dispose(): void;
}

/** WheelClearanceDebug：輪胎本體＋預留運動包絡（線框）。相容性標記為「待整車整合驗證」。 */
export function createWheelClearanceDebug(): WheelDebug {
  const group = new THREE.Group();
  group.name = 'WheelClearanceDebug';
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const tire = new THREE.CylinderGeometry(VEHICLE_DIMENSIONS.tireRadius, VEHICLE_DIMENSIONS.tireRadius, VEHICLE_DIMENSIONS.tireWidth, 24);
  tire.rotateZ(Math.PI / 2);
  const tireEdges = new THREE.EdgesGeometry(tire, 20);
  geos.push(tire, tireEdges);
  const mat = new THREE.LineBasicMaterial({ color: 0xffa040 });
  const matTravel = new THREE.LineBasicMaterial({ color: 0xff5050 });
  mats.push(mat, matTravel);
  const travel = new THREE.CylinderGeometry(ARCH.r - 0.04, ARCH.r - 0.04, VEHICLE_DIMENSIONS.tireWidth + 0.08, 24, 1, true);
  travel.rotateZ(Math.PI / 2);
  const travelEdges = new THREE.EdgesGeometry(travel, 20);
  geos.push(travel, travelEdges);
  for (const [name, x, z] of [
    ['FrontWheel_L', -VEHICLE_DIMENSIONS.trackWidth / 2, ARCH_Z.front],
    ['FrontWheel_R', VEHICLE_DIMENSIONS.trackWidth / 2, ARCH_Z.front],
    ['RearWheel_L', -VEHICLE_DIMENSIONS.trackWidth / 2, ARCH_Z.rear],
    ['RearWheel_R', VEHICLE_DIMENSIONS.trackWidth / 2, ARCH_Z.rear],
  ] as const) {
    const t = new THREE.LineSegments(tireEdges, mat);
    t.name = `Tire_${name}`;
    t.position.set(x, VEHICLE_DIMENSIONS.tireRadius, z);
    const e = new THREE.LineSegments(travelEdges, matTravel);
    e.name = `TravelEnvelope_${name}`;
    e.position.copy(t.position);
    group.add(t, e);
  }
  group.userData.status = '待整車整合驗證：轉向角、懸吊行程、車身側傾尚未以實際輪胎/懸吊資產測試';
  group.visible = false;
  return { group, dispose: () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); } };
}

export interface MegaRVBodyOptions {
  seed?: number;
  textureSize?: 1024 | 512;
}

export interface MegaRVBody {
  root: THREE.Group;
  body: THREE.Group;
  mountPoints: THREE.Group;
  colliders: THREE.Group;
  debugHelpers: THREE.Group;
  lod: THREE.LOD;
  materials: BodyMaterials;
  textures: BodyTextures;
  options: Required<MegaRVBodyOptions>;
  lodMeshes: Record<'LOD1' | 'LOD2', THREE.Mesh>;
  /** 目前顯示的 LOD（供預覽器/測試）。 */
  currentLod: LodName;
  forcedLod: LodName | null;
  mountDebug: { group: THREE.Group; dispose(): void };
  wheelDebug: WheelDebug;
  disposed: boolean;
}

function mergeToMesh(parts: Record<string, THREE.BufferGeometry>, mat: THREE.Material, name: string): THREE.Mesh {
  const geos = Object.values(parts);
  const merged = mergeGeometries(geos, false)!;
  geos.forEach((g) => g.dispose());
  merged.computeBoundingBox();
  merged.computeBoundingSphere();
  const m = new THREE.Mesh(merged, mat);
  m.name = name;
  return m;
}

export function createBodyLOD(body: THREE.Group, mat: THREE.Material): { lod: THREE.LOD; meshes: Record<'LOD1' | 'LOD2', THREE.Mesh> } {
  const lod = new THREE.LOD();
  lod.name = 'LOD';
  const proxy = new THREE.Group();
  proxy.name = 'LOD0';
  proxy.userData.note = '等級 0：顯示 Body 底下的具名部件（完整細節）';
  lod.addLevel(proxy, LOD_DISTANCES.LOD0);
  const m1 = mergeToMesh(createBodyGeometry(QUALITY.LOD1), mat, 'LOD1_Mesh');
  const m2 = mergeToMesh(createBodyGeometry(QUALITY.LOD2), mat, 'LOD2_Mesh');
  const g1 = new THREE.Group();
  g1.name = 'LOD1';
  g1.add(m1);
  const g2 = new THREE.Group();
  g2.name = 'LOD2';
  g2.add(m2);
  lod.addLevel(g1, LOD_DISTANCES.LOD1);
  lod.addLevel(g2, LOD_DISTANCES.LOD2);
  lod.autoUpdate = false;
  void body;
  return { lod, meshes: { LOD1: m1, LOD2: m2 } };
}

/** 每幀呼叫：依相機距離切換 LOD；錨點與碰撞不變（它們不在 LOD 內）。 */
export function updateBodyLOD(a: MegaRVBody, camera: THREE.Camera): LodName {
  let name: LodName;
  if (a.forcedLod) {
    name = a.forcedLod;
  } else {
    a.lod.update(camera);
    name = (['LOD0', 'LOD1', 'LOD2'] as const)[a.lod.getCurrentLevel()]!;
  }
  a.currentLod = name;
  a.body.visible = name === 'LOD0';
  a.lod.levels[1]!.object.visible = name === 'LOD1';
  a.lod.levels[2]!.object.visible = name === 'LOD2';
  return name;
}

export function setBodyLOD(a: MegaRVBody, level: LodName | null): void {
  a.forcedLod = level;
  a.currentLod = level ?? a.currentLod;
  a.body.visible = (level ?? 'LOD0') === 'LOD0';
  a.lod.levels[1]!.object.visible = level === 'LOD1';
  a.lod.levels[2]!.object.visible = level === 'LOD2';
}

export function createBodyColliders(): { group: THREE.Group; data: typeof COLLIDER_SPECS } {
  return { group: buildColliderGroup(), data: COLLIDER_SPECS };
}

export function createMegaRVBody(opts: MegaRVBodyOptions = {}): MegaRVBody {
  const options: Required<MegaRVBodyOptions> = { seed: opts.seed ?? MEGA_RV_SEED, textureSize: opts.textureSize ?? 1024 };
  const textures = createBodyTextures({ seed: options.seed, size: options.textureSize });
  const materials = createBodyMaterials(textures);
  const root = new THREE.Group();
  root.name = 'MegaRV_Root';
  const body = new THREE.Group();
  body.name = 'Body';
  const geos = createBodyGeometry(QUALITY.LOD0);
  for (const name of BODY_NODE_NAMES) {
    const g = geos[name];
    if (!g) throw new Error(`MegaRV: 缺少部件 ${name}`);
    const m = new THREE.Mesh(g, materials.atlas);
    m.name = name;
    body.add(m);
  }
  const mountPoints = createBodyMountPoints();
  const colliders = buildColliderGroup();
  const debugHelpers = new THREE.Group();
  debugHelpers.name = 'DebugHelpers';
  const mountDebug = createMountDebug();
  const wheelDebug = createWheelClearanceDebug();
  debugHelpers.add(mountDebug.group, wheelDebug.group);
  const { lod, meshes } = createBodyLOD(body, materials.atlas);
  root.add(body, mountPoints, colliders, debugHelpers, lod);
  const asset: MegaRVBody = {
    root, body, mountPoints, colliders, debugHelpers, lod, materials, textures, options,
    lodMeshes: meshes, currentLod: 'LOD0', forcedLod: null, mountDebug, wheelDebug, disposed: false,
  };
  setBodyLOD(asset, null);
  return asset;
}

export function countTriangles(obj: THREE.Object3D): number {
  let t = 0;
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) t += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position!.count) / 3;
  });
  return t;
}

export function lodTriangleCounts(a: MegaRVBody): Record<LodName, number> {
  return { LOD0: countTriangles(a.body), LOD1: countTriangles(a.lodMeshes.LOD1), LOD2: countTriangles(a.lodMeshes.LOD2) };
}

/** 完整釋放 Geometry / Material / Texture 與除錯資源。 */
export function disposeMegaRVBody(a: MegaRVBody): void {
  if (a.disposed) return;
  a.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh || (o as THREE.LineSegments).isLineSegments) {
      const gg = (o as THREE.Mesh).geometry;
      // 共用的線框幾何交給各自的 dispose；Mesh 幾何在此釋放
      if ((o as THREE.Mesh).isMesh) gg.dispose();
    }
  });
  (a.colliders.userData.dispose as (() => void) | undefined)?.();
  a.mountDebug.dispose();
  a.wheelDebug.dispose();
  a.materials.dispose();
  a.textures.dispose();
  a.root.removeFromParent();
  a.root.clear();
  a.disposed = true;
}

export const MOUNT_COUNT = MOUNT_SPECS.length;
void SH;
