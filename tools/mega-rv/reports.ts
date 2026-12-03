/**
 * 產生 ASSET_001 報告：manifest.json、geometry-report、performance-report、validation-report、nonmanifold-report。
 * 用法：node --disable-warning=ExperimentalWarning tools/mega-rv/reports.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import {
  createMegaRVBody, disposeMegaRVBody, lodTriangleCounts, BODY_NODE_NAMES, LOD_BUDGETS, LOD_DISTANCES, COLLIDER_SPECS,
  MEGA_RV_ASSET_ID, MEGA_RV_ASSET_VERSION, MEGA_RV_SEED,
} from '../../src/assets/vehicles/mega-rv/body/index.ts';
import { runGeometryChecks, nonManifoldReport, uvStats } from '../../src/assets/vehicles/mega-rv/body/geometryChecks.ts';
import { validateBodyDimensions, validateBodyGeometry, validateBodyMountPoints } from '../../src/assets/vehicles/mega-rv/validate.ts';
import { MOUNT_SPECS } from '../../src/assets/vehicles/mega-rv/VehicleMountPoints.ts';
import { VEHICLE_DIMENSIONS } from '../../src/assets/vehicles/mega-rv/VehicleDimensions.ts';
import { TILES } from '../../src/assets/vehicles/mega-rv/body/atlas.ts';

const dir = 'docs/mega-rv/reports';
mkdirSync(dir, { recursive: true });
const wj = (n: string, o: unknown): void => writeFileSync(`${dir}/${n}`, JSON.stringify(o, null, 1) + '\n');

const t0 = performance.now();
const a = createMegaRVBody();
const buildMs = performance.now() - t0;
const tc = lodTriangleCounts(a);

// 雜湊（可重現性）
const h = createHash('sha256');
a.body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { h.update(Buffer.from((m.geometry.attributes.position.array as Float32Array).buffer)); h.update(Buffer.from((m.geometry.index!.array as Uint16Array).buffer)); } });
const geoHash = h.digest('hex');
const texHash = createHash('sha256').update(Buffer.from(a.textures.pixels.albedo)).update(Buffer.from(a.textures.pixels.orm)).update(Buffer.from(a.textures.pixels.normal)).digest('hex');
const b = createMegaRVBody();
const h2 = createHash('sha256');
b.body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { h2.update(Buffer.from((m.geometry.attributes.position.array as Float32Array).buffer)); h2.update(Buffer.from((m.geometry.index!.array as Uint16Array).buffer)); } });
const reproducible = h2.digest('hex') === geoHash;
disposeMegaRVBody(b);

const tg = performance.now();
const rep = runGeometryChecks(a.body);
const checkMs = performance.now() - tg;
const nm = nonManifoldReport(a.body);
const rec = a.body.children.map((m) => {
  const g = (m as THREE.Mesh).geometry;
  return { node: m.name, triangles: (g.index!.count) / 3, vertices: g.attributes.position.count };
});
const vd = validateBodyDimensions(a), vg = validateBodyGeometry(a, rep), vm = validateBodyMountPoints(a);

// 記憶體估計
let geoBytes = 0;
a.root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { for (const att of Object.values(m.geometry.attributes)) geoBytes += (att as THREE.BufferAttribute).array.byteLength; geoBytes += m.geometry.index ? (m.geometry.index.array as Uint16Array).byteLength : 0; } });
const texBytes = (a.textures.size ** 2) * 4 * 3;

wj('geometry-report.json', { generatedBy: 'tools/mega-rv/reports.ts', checks: rep, checkMs, perNode: rec, note: '檢查在世界座標、焊接頂點（1e-5 m）上執行。容差：裂縫 0.2 mm、共面距離 0.1 mm、穿刺端點 0.2 mm 與重心餘裕 1e-4、近共面角 1e-4（吸收 float32 雜訊；詳見 nonmanifold 與監工審查）。' });
const uv = uvStats(a.body, TILES);
wj('uv-report.json', {
  method: '每個非零 UV 面積三角形的貼圖密度 d=UV 面積/世界面積；依貼圖區（paint=外殼環繞烤漆圖，其餘為各 tile）分區，區內以面積加權中位數為基準，badShare=偏離基準 ±15% 者的世界面積占比。',
  note: '零 UV 面積三角形（zeroUv）為與投影平面垂直的反壁/圓角窄面，已綁到單一貼圖座標（純色區）；anisoShare=方格形變（奇異值比−1）>15% 的面積占比（資訊）。tile 與 paint 圖皆以每公尺 1/TOTAL 的 UV 增量等向展開（roof/floor/interior 與 paint 密度一致；rubber/metal/skirt 因需覆蓋 12 m 長度而密度較低）。外殼的下緣圓角/內收/前臉外凸是在 UV 指定之後做的分段線性變形，會使這些帶狀區的密度偏離（見各零件 badShare）。',
  parts: uv,
});
wj('nonmanifold-report.json', {
  total: nm.total,
  maxFacesPerEdge: nm.maxFacesPerEdge,
  sameSideOverlapEdges: nm.groups.reduce((s, g) => s + g.sameSide, 0),
  explanation: '全部非流形邊的共邊面數上限見 maxFacesPerEdge（=3 時皆為「T 接縫」）；每條皆為 3 面共邊的「T 接縫」：兩片殼體表面（外蓋面+開口內側面）在邊線上與框條牆/輪拱板的側牆相遇；沒有任何兩片面朝同側重疊（sameSide=0）。',
  groups: nm.groups,
});
wj('performance-report.json', {
  triangles: tc, budgets: LOD_BUDGETS, lodDistances: LOD_DISTANCES, buildMs, textureSize: a.textures.size,
  textureBytes: texBytes, geometryBytes: geoBytes, materials: 1, bodyDrawCalls: a.body.children.length, lodDrawCalls: { LOD1: 1, LOD2: 1 },
  note: '主體 LOD0 為 20 個具名 Mesh（20 draw calls，單一共用材質）；LOD1/LOD2 為單一合併 Mesh（1 draw call）。桌面 1024²、行動 512²。',
});
wj('validation-report.json', { dimensions: vd, geometry: vg, mountPoints: vm, reproducibleSameSeed: reproducible });
wj('manifest.json', {
  assetId: MEGA_RV_ASSET_ID, version: MEGA_RV_ASSET_VERSION, seed: MEGA_RV_SEED, coordinateSystem: '+X 右（門側）、+Y 上、+Z 前、原點＝地面投影中心',
  dimensions: VEHICLE_DIMENSIONS, bodyNodes: [...BODY_NODE_NAMES], topNodes: ['MegaRV_Root', 'Body', 'MountPoints', 'Colliders', 'DebugHelpers', 'LOD'],
  triangles: tc, lodDistances: LOD_DISTANCES, textures: { desktop: 1024, mobile: 512, channels: ['albedo(sRGB)', 'ORM(G=rough,B=metal)', 'normal'] },
  materials: ['MegaRV_Body_Atlas (MeshStandardMaterial, FrontSide)'], dynamicLayers: ['uDynMask(R mud,G damage,B repair)', 'uMudAmount', 'uMudColor', 'uDamageAmount', 'uRepairAmount', 'uRepairTint'],
  mountPoints: MOUNT_SPECS.map((m) => ({ id: m.id, name: m.name, group: m.group, position: m.position, quaternion: m.quaternion, scale: m.scale, installDirection: m.installDirection, asset: m.asset, envelope: m.envelope, required: m.required })),
  colliders: COLLIDER_SPECS, hashes: { geometrySha256: geoHash, texturesSha256: texHash }, reproducibleSameSeed: reproducible,
  notInScopeThisPhase: ['玻璃', '保險桿', '格柵', '燈具', '後視鏡', '真實車門', '輪胎', '底盤'],
  compatibility: { wheelClearance: '待整車整合驗證：輪拱以 R=0.52 + 間隙設計；轉向角與懸吊行程尚未用實際輪胎/懸吊資產測試' },
});
const md = (r: { checks: { id: string; name: string; expected: string; actual: string; pass: boolean }[] }): string => r.checks.map((c) => `| ${c.pass ? '✅' : '❌'} | ${c.id} | ${c.name} | ${c.expected} | ${c.actual} |`).join('\n');
writeFileSync(`${dir}/validation-report.md`, `# ASSET_001 驗證報告（自動產生）\n\n同 seed 可重現：${reproducible}\n\n| | ID | 檢查 | 期望 | 實測 |\n|---|---|---|---|---|\n${md(vd)}\n${md(vg)}\n${md(vm)}\n`);
console.log('reports written', { tc, buildMs: Math.round(buildMs), nonManifold: nm.total, sameSide: nm.groups.reduce((s, g) => s + g.sameSide, 0), reproducible, pass: vd.pass && vg.pass && vm.pass });
disposeMegaRVBody(a);
