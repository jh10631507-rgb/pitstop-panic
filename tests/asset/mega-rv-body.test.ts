import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import {
  createMegaRVBody, disposeMegaRVBody, setBodyLOD, lodTriangleCounts, COLLIDER_SPECS, BODY_NODE_NAMES, MEGA_RV_SEED,
} from '../../src/assets/vehicles/mega-rv/body/index.ts';
import { runGeometryChecks, nonManifoldReport, uvStats } from '../../src/assets/vehicles/mega-rv/body/geometryChecks.ts';
import { TILES } from '../../src/assets/vehicles/mega-rv/body/atlas.ts';
import { validateBodyDimensions, validateBodyGeometry, validateBodyMountPoints, type ValidationResult } from '../../src/assets/vehicles/mega-rv/validate.ts';
import { SH, zFrontAt } from '../../src/assets/vehicles/mega-rv/body/layout.ts';
import { MOUNT_SPECS } from '../../src/assets/vehicles/mega-rv/VehicleMountPoints.ts';

const asset = createMegaRVBody();

function expectPass(r: ValidationResult): void {
  const bad = r.checks.filter((c) => !c.pass).map((c) => `${c.id} ${c.name}: 期望 ${c.expected} 實際 ${c.actual}`);
  assert.deepEqual(bad, []);
}

test('尺寸驗證（C1-1..12）', () => expectPass(validateBodyDimensions(asset)));
test('幾何/開口/節點/預算驗證', () => expectPass(validateBodyGeometry(asset)));
test('錨點驗證（51 必要、ID 唯一、方向）', () => expectPass(validateBodyMountPoints(asset)));

test('幾何檢查全部為 0', () => {
  const r = runGeometryChecks(asset.body);
  assert.equal(r.degenerate, 0);
  for (const k of ['flippedNormals', 'duplicateFaces', 'coplanarOverlaps', 'cracks', 'selfIntersections'] as const) assert.equal(r[k].count, 0, k);
  assert.equal(r.uvOutOfRange + r.nanValues + r.doubleSidedMaterials, 0);
});

test('非流形邊：無任何同側重疊（疊面），其餘皆為多片殼體交會處的 T 接縫', () => {
  const r = nonManifoldReport(asset.body);
  assert.ok(r.total > 0);
  assert.equal(r.maxFacesPerEdge, 3, '不得出現 4 面以上共邊');
  assert.equal(r.groups.reduce((s, g) => s + g.sameSide, 0), 0, r.unexpected.join('\n'));
  // 每條非流形邊至多 3 個面（殼面+切面+框牆），不得出現 4 面以上的堆疊
  assert.deepEqual(r.unexpected, []);
});

test('零件內無非流形邊：任一單一零件自身必須為流形（T 接縫僅允許跨零件）', () => {
  const r = nonManifoldReport(asset.body);
  const single = r.groups.filter((g) => !g.key.includes(' + '));
  assert.deepEqual(single.map((g) => `${g.key}:${g.count}`), []);
});

test('擋風中柱寬 ≥0.08 m 且兩側玻璃開口貫穿', () => {
  const r = validateBodyGeometry(asset);
  assert.ok(r.checks.some((c) => c.id === 'C1-15c-Windshield 中柱（寬 0.12 m）' && c.pass));
});

test('同 seed 重建：幾何與貼圖雜湊相同；不同 seed 貼圖不同', () => {
  const hash = (a: ReturnType<typeof createMegaRVBody>): string => {
    const h = createHash('sha256');
    a.body.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { h.update(Buffer.from((m.geometry.attributes.position.array as Float32Array).buffer)); h.update(Buffer.from((m.geometry.index!.array as Uint16Array).buffer)); } });
    h.update(Buffer.from(a.textures.pixels.albedo));
    return h.digest('hex');
  };
  const b = createMegaRVBody();
  assert.equal(hash(b), hash(asset));
  const c = createMegaRVBody({ seed: MEGA_RV_SEED + 1 });
  assert.notEqual(hash(c), hash(asset));
  disposeMegaRVBody(b); disposeMegaRVBody(c);
});

test('LOD 切換：錨點與碰撞不變、三角預算', () => {
  const snap = (): string => JSON.stringify([asset.mountPoints.children.map((o) => [o.name, o.position.toArray(), o.quaternion.toArray()]), COLLIDER_SPECS]);
  const before = snap();
  for (const l of ['LOD1', 'LOD2', 'LOD0'] as const) setBodyLOD(asset, l);
  assert.equal(snap(), before);
  const t = lodTriangleCounts(asset);
  assert.ok(t.LOD0 <= 6000 && t.LOD1 <= 3000 && t.LOD2 <= 800, JSON.stringify(t));
  setBodyLOD(asset, null);
});

test('貼圖：512 行動版尺寸；DataTexture 長寬一致', () => {
  const m = createMegaRVBody({ textureSize: 512 });
  assert.equal(m.textures.size, 512);
  assert.equal(m.textures.albedo.image.width, 512);
  disposeMegaRVBody(m);
});

test('材質：單一材質、FrontSide、具名動態疊層介面', () => {
  assert.equal(asset.materials.atlas.side, THREE.FrontSide);
  const u = asset.materials.dynamic.uniforms;
  for (const k of ['uDynMask', 'uMudAmount', 'uDamageAmount', 'uRepairAmount']) assert.ok(k in u, k);
  assert.ok(asset.textures.pixels.orm.length > 0);
});

test('碰撞為複合（非單一方塊）；門洞與梯口可通行，牆實心', () => {
  assert.ok(COLLIDER_SPECS.length >= 8);
  const hit = (o: THREE.Vector3, d: THREE.Vector3, len: number): boolean => {
    const ray = new THREE.Ray(o, d.clone().normalize());
    for (const s of COLLIDER_SPECS) {
      const q = new THREE.Quaternion(...s.quaternion);
      const inv = q.clone().invert();
      const c = new THREE.Vector3(...s.center);
      const lr = new THREE.Ray(ray.origin.clone().sub(c).applyQuaternion(inv), ray.direction.clone().applyQuaternion(inv));
      const box = new THREE.Box3(new THREE.Vector3(...s.halfExtents).multiplyScalar(-1), new THREE.Vector3(...s.halfExtents));
      const p = lr.intersectBox(box, new THREE.Vector3());
      if (p && p.distanceTo(lr.origin) <= len) return true;
    }
    return false;
  };
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  assert.equal(hit(V(1.7, 1.6, 2.45), V(-1, 0, 0), 1.2), false, '門洞應可通行');
  assert.equal(hit(V(1.7, 1.6, 0), V(-1, 0, 0), 1.0), true, '側牆應實心');
  assert.equal(hit(V(-0.6, 3.6, 2.45), V(0, -1, 0), 1.2), false, '梯口應可通行');
  assert.equal(hit(V(0.8, 3.6, 0), V(0, -1, 0), 1.2), true, '車頂甲板應實心');
  assert.equal(hit(V(0, 1.5, 0), V(1, 0, 0), 1.0), false, '走道應可通行');
});

test('碰撞方塊不得伸出外殼（外凸 ≤0.05 m）', () => {
  const sdf = (s: (typeof COLLIDER_SPECS)[number], p: THREE.Vector3): number => {
    if (s.purpose === 'rear-body') { const R = SH.Rr; const qx = Math.abs(p.x) - (SH.halfW - R), qz = (SH.zRear + R) - p.z; return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) - R; }
    const R = SH.Rf; const zf = zFrontAt(Math.min(2.925, Math.max(0.38, p.y)));
    return Math.hypot(Math.max(Math.abs(p.x) - (SH.halfW - R), 0), Math.max(p.z - (zf - R), 0)) - R;
  };
  let worst = -9;
  for (const s of COLLIDER_SPECS) {
    if (s.purpose !== 'front-body' && s.purpose !== 'rear-body') continue;
    const q = new THREE.Quaternion(...s.quaternion);
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      const p = new THREE.Vector3(sx * s.halfExtents[0], sy * s.halfExtents[1], sz * s.halfExtents[2]).applyQuaternion(q).add(new THREE.Vector3(...s.center));
      worst = Math.max(worst, sdf(s, p));
    }
  }
  assert.ok(worst <= 0.05 + 1e-9, `最大外凸 ${worst}`);
});

test('只含規格內節點；無禁止件（玻璃/保險桿/輪胎等）', () => {
  const names = new Set<string>();
  asset.body.traverse((o) => names.add(o.name));
  for (const n of names) if (n && n !== 'Body') assert.ok((BODY_NODE_NAMES as readonly string[]).includes(n), n);
  assert.ok(!MOUNT_SPECS.some((m) => m.name.length === 0));
});

test('完整 dispose', () => {
  const m = createMegaRVBody();
  const disposedSet = new Set<THREE.BufferGeometry>();
  const geos: THREE.BufferGeometry[] = [];
  m.root.traverse((o) => { const x = o as THREE.Mesh; if (x.isMesh) geos.push(x.geometry); });
  new Set(geos).forEach((g) => g.addEventListener('dispose', () => disposedSet.add(g)));
  const tex = [m.textures.albedo, m.textures.orm, m.textures.normal];
  let td = 0;
  tex.forEach((t) => t.addEventListener('dispose', () => td++));
  let md = 0;
  m.materials.atlas.addEventListener('dispose', () => md++);
  disposeMegaRVBody(m);
  assert.equal(disposedSet.size, new Set(geos).size);
  assert.equal(td, 3);
  assert.equal(md, 1);
  assert.equal(m.root.children.length, 0);
});

test('UV 密度：主要外殼/內裝區 badShare ≤10%，且無 NaN UV（D-R02-001）', () => {
  const stats = uvStats(asset.body, TILES);
  const get = (part: string, zone: string): number => stats.find((s) => s.part === part)!.zones.find((z) => z.zone === zone)!.badShare;
  for (const [part, zone] of [
    ['LeftShell', 'paint'], ['RightShell', 'paint'], ['RearShell', 'paint'], ['FloorShell', 'floor'],
    ['InteriorWall_L', 'interior'], ['InteriorWall_R', 'interior'], ['InteriorCeiling', 'interior'], ['RoofShell', 'roof'],
  ] as const) assert.ok(get(part, zone) <= 0.1, `${part}/${zone} badShare=${get(part, zone)}`);
  asset.body.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) for (const v of m.geometry.attributes.uv!.array as Float32Array) assert.ok(Number.isFinite(v));
  });
});
