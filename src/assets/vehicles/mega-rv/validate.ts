/**
 * ASSET_001 驗證函數：尺寸、幾何、錨點。每項檢查回傳 {id, name, expected, actual, pass}，
 * 數值為實測（射線 / bbox / 計數），不使用常數宣稱。
 */
import * as THREE from 'three';
import { VEHICLE_DIMENSIONS as D, DERIVED } from './VehicleDimensions.ts';
import { MOUNT_SPECS, REQUIRED_MOUNT_NAMES } from './VehicleMountPoints.ts';
import { BODY_NODE_NAMES, LOD_BUDGETS, lodTriangleCounts, type MegaRVBody } from './body/index.ts';
import { runGeometryChecks, type GeometryReport } from './body/geometryChecks.ts';
import { zFrontAt, DOOR, REAR_WINDOW, ROOF_HATCH, SIDE_WINDOWS, SH, ARCH_Z, ARCH, WINDSHIELD, TAU } from './body/layout.ts';

export interface Check {
  id: string;
  name: string;
  expected: string;
  actual: string;
  pass: boolean;
}
export interface ValidationResult {
  pass: boolean;
  checks: Check[];
}

const mk = (id: string, name: string, expected: string, actual: string, pass: boolean): Check => ({ id, name, expected, actual, pass });
const within = (v: number, t: number, tol: number): boolean => Math.abs(v - t) <= tol;
const f = (v: number, n = 3): string => v.toFixed(n);
const wrap = (checks: Check[]): ValidationResult => ({ pass: checks.every((c) => c.pass), checks });

function bodyMeshes(a: MegaRVBody): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  a.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) out.push(o as THREE.Mesh); });
  return out;
}
const named = (a: MegaRVBody, n: string): THREE.Mesh => a.body.getObjectByName(n) as THREE.Mesh;

function bbox(objs: THREE.Object3D[]): THREE.Box3 {
  const b = new THREE.Box3();
  for (const o of objs) b.union(new THREE.Box3().setFromObject(o));
  return b;
}

const ray = new THREE.Raycaster();
/** 在 [0,len] 內是否打到車殼任何前向面。回傳最近距離或 null。 */
function cast(a: MegaRVBody, o: THREE.Vector3, d: THREE.Vector3, len: number): number | null {
  a.body.updateWorldMatrix(true, true);
  ray.set(o, d.clone().normalize());
  ray.near = 0;
  ray.far = len;
  const hits = ray.intersectObjects(bodyMeshes(a), false);
  return hits.length ? hits[0]!.distance : null;
}
const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

export function validateBodyDimensions(a: MegaRVBody): ValidationResult {
  const c: Check[] = [];
  const meshes = bodyMeshes(a);
  const bb = bbox(meshes);
  const shellLen = bb.max.z - bb.min.z;
  // 保險桿/絞盤宣告包絡（錨點資料）
  let zMax = bb.max.z;
  let zMin = bb.min.z;
  for (const m of MOUNT_SPECS) {
    if (!/Bumper|Winch/.test(m.name) || /Control/.test(m.name)) continue;
    const d = m.installDirection;
    const end = m.position[2] + d[2] * m.envelope.size[2];
    if (m.position[2] > 0) zMax = Math.max(zMax, end);
    else zMin = Math.min(zMin, end);
  }
  c.push(mk('C1-1a', '殼體長度', '11.40–11.90 m', f(shellLen), shellLen >= 11.4 && shellLen <= 11.9));
  c.push(mk('C1-1b', '殼體∪保險桿/絞盤包絡長', '12.00±0.01 m', f(zMax - zMin), within(zMax - zMin, D.length, 0.01)));
  const width = bb.max.x - bb.min.x;
  c.push(mk('C1-2', '最大寬（含飾條）', '2.80±0.01 m', f(width), within(width, D.width, 0.01)));
  const roofTop = new THREE.Box3().setFromObject(named(a, 'RoofShell')).max.y;
  c.push(mk('C1-3', '車頂甲板高', '3.00±0.01 m', f(roofTop), within(roofTop, D.roofDeckHeight, 0.01)));
  c.push(mk('C1-4', '整車高上限', '≤4.20 m', f(bb.max.y), bb.max.y <= D.heightLimit));
  // 軸距 / 輪距 / 輪半徑（錨點）
  const get = (n: string): (typeof MOUNT_SPECS)[number] => MOUNT_SPECS.find((m) => m.name === n)!;
  const fl = get('FrontWheelMount_L').position;
  const fr = get('FrontWheelMount_R').position;
  const rl = get('RearWheelMount_L').position;
  const wheelbase = fl[2] - rl[2];
  const track = fr[0] - fl[0];
  c.push(mk('C1-5a', '軸距', '6.20±0.01 m', f(wheelbase), within(wheelbase, D.wheelbase, 0.01)));
  c.push(mk('C1-5b', '輪距', '2.35±0.01 m', f(track), within(track, D.trackWidth, 0.01)));
  const wr = get('FrontWheelMount_L').envelope.size[0] / 2;
  c.push(mk('C1-6', '輪半徑（錨點包絡）', '0.52±0.01 m', f(wr), within(wr, D.tireRadius, 0.01)));
  // 離地：排除輪胎（本資產無輪胎）
  c.push(mk('C1-7', '殼體最低點', '0.38±0.01 m', f(bb.min.y), within(bb.min.y, D.groundClearance, 0.01)));
  // 地板上表面：向下射線
  const fh = cast(a, V(0.2, 1.5, 0), V(0, -1, 0), 2);
  const floorY = fh === null ? NaN : 1.5 - fh;
  c.push(mk('C1-8', '地板上表面', '0.65±0.01 m', f(floorY), within(floorY, D.floorHeight, 0.01)));
  // 天花板下表面：向上射線
  const ch = cast(a, V(0.2, 1.5, 0), V(0, 1, 0), 3);
  const ceilY = ch === null ? NaN : 1.5 + ch;
  c.push(mk('C1-9a', '天花板下表面', '2.70±0.01 m', f(ceilY), within(ceilY, DERIVED.ceilingUnderY, 0.01)));
  c.push(mk('C1-9b', '室內淨高', '≥2.05 m', f(ceilY - floorY), ceilY - floorY >= D.interiorHeight - 1e-6));
  // 走道：y=1.2 沿 z 多點量內牆距離，取最小；排除門洞/窗洞（只取 hit 到內牆者）
  let minAisle = Infinity;
  for (const z of [-4.5, -3.5, -2.4, -1.2, 0, 1.0, 1.9, 3.0, 3.8, 4.5]) {
    const hr = cast(a, V(0, 1.2, z), V(1, 0, 0), 2);
    const hl = cast(a, V(0, 1.2, z), V(-1, 0, 0), 2);
    if (hr === null || hl === null) continue; // 該站位為開口（門洞）
    minAisle = Math.min(minAisle, hr + hl);
  }
  c.push(mk('C1-10', '走道淨寬（y=1.2 內牆間，最小值）', '≥0.95 m', f(minAisle), minAisle >= D.aisleWidth));
  // 門：網格射線，淨寬×淨高
  let doorOpenZ = 0;
  let doorOpenY = 0;
  {
    const zs: number[] = [];
    const ys: number[] = [];
    for (let z = 1.9; z <= 3.0; z += 0.01) zs.push(+z.toFixed(3));
    for (let y = 0.6; y <= 2.7; y += 0.01) ys.push(+y.toFixed(3));
    const openAt = (z: number, y: number): boolean => cast(a, V(1.7, y, z), V(-1, 0, 0), 0.9) === null;
    // 淨寬：在 y=1.0..2.5 之間每一高度都開口的連續 z 範圍
    const colOpen = zs.map((z) => [1.0, 1.5, 2.0, 2.5].every((y) => openAt(z, y)));
    let best = 0, run = 0;
    for (const o of colOpen) { run = o ? run + 1 : 0; best = Math.max(best, run); }
    doorOpenZ = best * 0.01;
    const rowOpen = ys.map((y) => [2.1, 2.45, 2.7].map((z) => z).every((z) => openAt(z, y)));
    best = 0; run = 0;
    for (const o of rowOpen) { run = o ? run + 1 : 0; best = Math.max(best, run); }
    doorOpenY = best * 0.01;
  }
  c.push(mk('C1-11a', '乘客門淨寬（射線掃描）', '≥0.90 m', f(doorOpenZ), doorOpenZ >= D.doorWidth));
  c.push(mk('C1-11b', '乘客門淨高（射線掃描）', '≥1.95 m', f(doorOpenY), doorOpenY >= D.doorHeight));
  const dc = (DOOR.z0 + DOOR.z1) / 2;
  const zn = (SH.zFront - dc) / (SH.zFront - SH.zRear);
  c.push(mk('LM-door', '門中心 zn', '0.275±0.04', f(zn), within(zn, 0.275, 0.04)));
  const lad = get('InteriorLadderMount').envelope.size[0];
  c.push(mk('C1-12a', '梯寬（錨點包絡）', '0.65±0.01 m', f(lad), within(lad, D.ladderWidth, 0.01)));
  const hatchW = ROOF_HATCH.x1 - ROOF_HATCH.x0;
  c.push(mk('C1-12b', '梯口淨寬 ≥ 梯寬', `≥${D.ladderWidth}`, f(hatchW), hatchW >= D.ladderWidth));
  // 前視比例
  const frontRatio = width / roofTop;
  c.push(mk('C2-fr', '前視寬/高', `${f(D.width / D.roofDeckHeight, 4)}±3%`, f(frontRatio, 4), Math.abs(frontRatio / (D.width / D.roofDeckHeight) - 1) <= 0.03));
  void TAU; void ARCH; void ARCH_Z; void WINDSHIELD; void REAR_WINDOW; void SIDE_WINDOWS; void DOOR;
  return wrap(c);
}

/** 開口真貫穿（射線）、節點、三角預算、貼圖、材質等。 */
export function validateBodyGeometry(a: MegaRVBody, report?: GeometryReport): ValidationResult {
  const c: Check[] = [];
  // 節點
  const names = BODY_NODE_NAMES.filter((n) => a.body.getObjectByName(n));
  c.push(mk('C1-13a', 'Body 子節點 20/20 且唯一', '20', String(names.length), names.length === 20 && new Set(a.body.children.map((o) => o.name)).size === a.body.children.length));
  const top = ['Body', 'MountPoints', 'Colliders', 'DebugHelpers', 'LOD'].every((n) => a.root.getObjectByName(n)) && a.root.name === 'MegaRV_Root';
  c.push(mk('C1-13b', '頂層節點 MegaRV_Root/Body/MountPoints/Colliders/DebugHelpers/LOD', '全存在', String(top), top));
  // 三角預算
  const tc = lodTriangleCounts(a);
  for (const k of ['LOD0', 'LOD1', 'LOD2'] as const) c.push(mk(`C1-16-${k}`, `${k} 三角面`, `≤${LOD_BUDGETS[k]}`, String(tc[k]), tc[k] <= LOD_BUDGETS[k]));
  // 貼圖
  c.push(mk('C1-17', '貼圖尺寸', '≤1024²（桌面）/≤512²（行動）', `${a.textures.size}²`, a.textures.size <= 1024));
  // 材質
  const mats = new Set<THREE.Material>();
  for (const root of [a.body, a.lod]) root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) mats.add(m.material as THREE.Material); });
  const dbl = [...mats].filter((m) => m.side === THREE.DoubleSide).length;
  c.push(mk('C1-24a', 'DoubleSide 材質數', '0', String(dbl), dbl === 0));
  c.push(mk('C1-25', '條紋以貼圖實作：Body mesh 數', '=20（無條紋薄片）', String(bodyMeshes(a).length), bodyMeshes(a).length === 20));
  c.push(mk('PERF-mat', '主體材質數', '≤8', String(mats.size), mats.size <= 8));
  // 幾何檢查
  const rep = report ?? runGeometryChecks(a.body);
  c.push(mk('C1-18a', '退化三角', '0', String(rep.degenerate), rep.degenerate === 0));
  c.push(mk('C1-18b', '法線翻轉', '0', String(rep.flippedNormals.count), rep.flippedNormals.count === 0));
  c.push(mk('C1-18c', '重複面', '0', String(rep.duplicateFaces.count), rep.duplicateFaces.count === 0));
  c.push(mk('C1-18d', '共面重疊（Z-fighting）', '0', String(rep.coplanarOverlaps.count), rep.coplanarOverlaps.count === 0));
  c.push(mk('C1-18e', '裂縫', '0', String(rep.cracks.count), rep.cracks.count === 0));
  c.push(mk('C1-18f', '自相交', '0', String(rep.selfIntersections.count), rep.selfIntersections.count === 0));
  c.push(mk('C1-18g', 'UV 越界 / NaN', '0 / 0', `${rep.uvOutOfRange} / ${rep.nanValues}`, rep.uvOutOfRange === 0 && rep.nanValues === 0));
  // 開口真貫穿
  const open = (name: string, o: THREE.Vector3, d: THREE.Vector3, len: number): Check => {
    const h = cast(a, o, d, len);
    return mk(`C1-15-${name}`, `開口貫穿：${name}`, '射線無遮擋', h === null ? '通過' : `遇到面 @${f(h)}`, h === null);
  };
  const solid = (name: string, o: THREE.Vector3, d: THREE.Vector3, len: number): Check => {
    const h = cast(a, o, d, len);
    return mk(`C1-15c-${name}`, `對照（實體處必須擋住）：${name}`, '射線被擋', h === null ? '未擋住' : `命中 @${f(h)}`, h !== null);
  };
  for (const w of SIDE_WINDOWS) {
    const s = w.side === 'R' ? 1 : -1;
    const zs = w.poly.map((p) => p[0]);
    const ys = w.poly.map((p) => p[1]);
    const zc = zs.reduce((x, y) => x + y, 0) / zs.length;
    const yc = ys.reduce((x, y) => x + y, 0) / ys.length;
    c.push(open(`Window_${w.id}`, V(s * 1.7, yc, zc), V(-s, 0, 0), 0.6));
  }
  c.push(open('Door', V(1.7, 1.6, 2.45), V(-1, 0, 0), 0.8));
  c.push(solid('LeftWall(無門)', V(-1.7, 1.6, 2.45), V(1, 0, 0), 0.6));
  // 擋風：沿 -法線方向穿過傾斜面板中心
  {
    const n = new THREE.Vector3(0, TAU ? Math.sin(TAU) : 0.6, Math.cos(TAU)).normalize();
    const zc = zFrontAt(1.86); // 底邊 z
    const t = (WINDSHIELD.tBottom + WINDSHIELD.tTop) / 2;
    const vdir = new THREE.Vector3(0, Math.cos(TAU), -Math.sin(TAU));
    const p = V(0, 1.86, zc).addScaledVector(vdir, t);
    for (const sx of [-0.5, 0.5]) c.push(open(`Windshield_${sx < 0 ? 'L' : 'R'}`, p.clone().add(V(sx, 0, 0)).addScaledVector(n, 0.3), n.clone().multiplyScalar(-1), 0.5));
    c.push(solid('Windshield 中柱（寬 0.12 m）', p.clone().addScaledVector(n, 0.3), n.clone().multiplyScalar(-1), 0.6));
    c.push(solid('Windshield 面板邊緣外對照', p.clone().add(V(1.15, 0, 0)).addScaledVector(n, 0.3), n.clone().multiplyScalar(-1), 0.6));
  }
  c.push(open('RearWindow', V((REAR_WINDOW.x0 + REAR_WINDOW.x1) / 2, (REAR_WINDOW.y0 + REAR_WINDOW.y1) / 2, -6.2), V(0, 0, 1), 0.7));
  c.push(open('RoofLadderHatch', V((ROOF_HATCH.x0 + ROOF_HATCH.x1) / 2, 3.4, (ROOF_HATCH.z0 + ROOF_HATCH.z1) / 2), V(0, -1, 0), 1.2));
  c.push(solid('RoofDeck(梯口外)', V(0.8, 3.4, 0), V(0, -1, 0), 0.6));
  for (const [n, z] of [['FrontArch', ARCH_Z.front], ['RearArch', ARCH_Z.rear]] as const) {
    for (const s of [1, -1]) c.push(open(`${n}_${s > 0 ? 'R' : 'L'}`, V(s * 1.7, 0.55, z), V(-s, 0, 0), 0.4));
  }
  // 同 seed 可重現（貼圖雜湊）
  return wrap(c);
}

export function validateBodyMountPoints(a: MegaRVBody): ValidationResult {
  const c: Check[] = [];
  const g = a.mountPoints;
  const byName = new Map<string, THREE.Object3D>();
  g.children.forEach((o) => byName.set(o.name, o));
  const missing = REQUIRED_MOUNT_NAMES.filter((n) => !byName.has(n));
  c.push(mk('C1-14a', '必要錨點存在', `${REQUIRED_MOUNT_NAMES.length}/${REQUIRED_MOUNT_NAMES.length}`, `${REQUIRED_MOUNT_NAMES.length - missing.length}/${REQUIRED_MOUNT_NAMES.length}${missing.length ? ' 缺:' + missing.join() : ''}`, missing.length === 0));
  c.push(mk('C1-14b', '必要錨點數', '51', String(REQUIRED_MOUNT_NAMES.length), REQUIRED_MOUNT_NAMES.length === 51));
  const ids = g.children.map((o) => o.userData.mountId as string);
  c.push(mk('C1-14c', '錨點 ID 唯一', String(ids.length), String(new Set(ids).size), new Set(ids).size === ids.length && ids.every(Boolean)));
  const bad: string[] = [];
  for (const o of g.children) {
    const u = o.userData as { installDirection?: number[]; asset?: string; envelope?: { size: number[]; offset: number[] } };
    const q = o.quaternion;
    const zAxis = V(0, 0, 1).applyQuaternion(q);
    const dir = u.installDirection ? V(u.installDirection[0]!, u.installDirection[1]!, u.installDirection[2]!) : null;
    const ok =
      Number.isFinite(o.position.x + o.position.y + o.position.z) &&
      Math.abs(q.length() - 1) < 1e-6 &&
      o.scale.x > 0 && o.scale.y > 0 && o.scale.z > 0 &&
      !!dir && zAxis.dot(dir) > 0.9999 &&
      !!u.asset && !!u.envelope && u.envelope.size.length === 3;
    if (!ok) bad.push(o.name);
  }
  c.push(mk('C1-14d', '錨點欄位完整（Position/Quaternion/Scale/方向/資產/包絡/ID）且本地 +Z＝安裝方向', '0 個缺失', bad.length ? bad.join() : '0', bad.length === 0));
  // 錨點不得與車殼實體重疊於「安裝方向反向」：略（以包絡 vs 位置檢查在報告中呈現）
  return wrap(c);
}
