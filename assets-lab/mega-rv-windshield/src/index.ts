import * as THREE from 'three';
import { DEFAULT_OPENING, OpeningSpec, Side } from './spec.ts';
import { DETAIL, Detail, buildGlassPane, buildSeal, buildOuterFrame, buildInnerTrim, buildDivider, windowOutline, loopOf } from './geometry.ts';
import { createWindshieldTextures, DAMAGE_STATES, DamageState, Quality, WindshieldTextures } from './textures.ts';
import { createWindshieldMaterials, WindshieldMaterials } from './materials.ts';
import { createWindshieldMountPoints, anchorTable } from './mounts.ts';
import { sha256 } from './hash.ts';
export * from './spec.ts';
export { DAMAGE_STATES, createWindshieldTextures, createWindshieldMaterials, createWindshieldMountPoints, DETAIL };
export type { DamageState, Quality, Detail, WindshieldTextures, WindshieldMaterials };
export * from './validate.ts';
export { createWindshieldFallbackEnvironment } from './env.ts';

export const ASSET_ID = 'ASSET_002';
export const ASSET_VERSION = '0.1.0';
export const LOD_DISTANCES = [0, 18, 45] as const;
export type LodName = 'LOD0' | 'LOD1' | 'LOD2';

export interface WindshieldOptions { seed?: number; spec?: OpeningSpec; quality?: Quality; applyTilt?: boolean; textures?: boolean }
export interface WindshieldState {
  spec: OpeningSpec; seed: number; quality: Quality; dirt: number; damage: DamageState;
  textures: WindshieldTextures | null; materials: WindshieldMaterials; geometries: THREE.BufferGeometry[]; meshes: Record<LodName, THREE.Mesh[]>;
  disposed: boolean; applyTilt: boolean;
}
export const getState = (root: THREE.Object3D): WindshieldState => {
  const s = root.userData.windshield as WindshieldState | undefined;
  if (!s) throw new Error('not a MegaRV_Windshield_Root');
  return s;
};

export function createWindshieldGeometry(spec: OpeningSpec, lod: LodName = 'LOD0') {
  const d = DETAIL[lod];
  return { glassL: buildGlassPane(spec, d, 1), glassR: buildGlassPane(spec, d, -1) };
}
export function createWindshieldSeals(spec: OpeningSpec, lod: LodName = 'LOD0') {
  const d = DETAIL[lod];
  return { sealL: buildSeal(spec, d, 1), sealR: buildSeal(spec, d, -1) };
}
export function createWindshieldFrames(spec: OpeningSpec, lod: LodName = 'LOD0') {
  const d = DETAIL[lod];
  return { outerFrame: buildOuterFrame(spec, d), innerFrame: d.trim ? buildInnerTrim(spec, d) : null, divider: buildDivider(spec, d) };
}

function nameFor(base: string, lod: LodName) { return lod === 'LOD0' ? base : `${base}_${lod}`; }

/** Build the meshes of one LOD level. */
function buildLevel(spec: OpeningSpec, lod: LodName, m: WindshieldMaterials, quality: Quality, geos: THREE.BufferGeometry[]) {
  const G = createWindshieldGeometry(spec, lod), S = createWindshieldSeals(spec, lod), F = createWindshieldFrames(spec, lod);
  const mesh = (name: string, g: THREE.BufferGeometry, mat: THREE.Material, ro: number) => {
    geos.push(g); const o = new THREE.Mesh(g, mat); o.name = nameFor(name, lod); o.renderOrder = ro; o.castShadow = false; o.receiveShadow = false; o.userData.lod = lod; return o;
  };
  const glass = m.glassFor(quality);
  return {
    glass: [mesh('WindshieldGlass_L', G.glassL, glass, 3), mesh('WindshieldGlass_R', G.glassR, glass, 3)],
    seals: [mesh('WindshieldRubberSeal_L', S.sealL, m.rubber, 1), mesh('WindshieldRubberSeal_R', S.sealR, m.rubber, 1)],
    frames: [mesh('WindshieldOuterFrame', F.outerFrame, m.metal, 1), ...(F.innerFrame ? [mesh('WindshieldInnerFrame', F.innerFrame, m.trim, 1)] : []), mesh('WindshieldCenterDivider', F.divider, m.metal, 1)],
  };
}

/** Rebuilds LOD node: THREE.LOD with LOD0 marker (Glass/Seals/Frames hold LOD0 geometry) + LOD1/LOD2 groups. */
export function createWindshieldLOD(spec: OpeningSpec, m: WindshieldMaterials, quality: Quality, geos: THREE.BufferGeometry[], meshes: Record<LodName, THREE.Mesh[]>, level0: THREE.Object3D[]) {
  const lod = new THREE.LOD(); lod.name = 'LOD';
  const g0 = new THREE.Group(); g0.name = 'LOD0'; lod.addLevel(g0, LOD_DISTANCES[0]);
  for (const [i, ln] of (['LOD1', 'LOD2'] as LodName[]).entries()) {
    const grp = new THREE.Group(); grp.name = ln;
    const L = buildLevel(spec, ln, m, quality, geos);
    for (const x of [...L.glass, ...L.seals, ...L.frames]) { grp.add(x); meshes[ln].push(x); }
    lod.addLevel(grp, LOD_DISTANCES[i + 1]);
  }
  const orig = lod.update.bind(lod);
  lod.update = (cam: THREE.Camera) => { orig(cam); level0.forEach(o => (o.visible = lod.getCurrentLevel() === 0)); };
  return lod;
}
/** Force a level (0|1|2) or 'auto'. */
export function setWindshieldLOD(root: THREE.Object3D, level: 0 | 1 | 2 | 'auto') {
  const lod = root.getObjectByName('LOD') as THREE.LOD;
  const l0 = ['Glass', 'Seals', 'Frames'].map(n => root.getObjectByName(n)!);
  if (level === 'auto') { lod.autoUpdate = true; return; }
  lod.autoUpdate = false;
  lod.levels.forEach((lv, i) => { lv.object.visible = i === level; });
  l0.forEach(o => (o.visible = level === 0));
}

export function createMegaRVWindshield(opts: WindshieldOptions = {}): THREE.Group {
  const spec = opts.spec ?? DEFAULT_OPENING, seed = opts.seed ?? 1337, quality = opts.quality ?? 'desktop';
  const useTex = opts.textures ?? (typeof document !== 'undefined');
  const textures = useTex ? createWindshieldTextures(spec, quality, seed) : null;
  const materials = createWindshieldMaterials(textures, spec);
  const geometries: THREE.BufferGeometry[] = [];
  const root = new THREE.Group(); root.name = 'MegaRV_Windshield_Root';
  const glass = new THREE.Group(); glass.name = 'Glass';
  const seals = new THREE.Group(); seals.name = 'Seals';
  const frames = new THREE.Group(); frames.name = 'Frames';
  const meshes: Record<LodName, THREE.Mesh[]> = { LOD0: [], LOD1: [], LOD2: [] };
  const L0 = buildLevel(spec, 'LOD0', materials, quality, geometries);
  L0.glass.forEach(x => glass.add(x)); L0.seals.forEach(x => seals.add(x)); L0.frames.forEach(x => frames.add(x));
  meshes.LOD0.push(...L0.glass, ...L0.seals, ...L0.frames);
  const details = new THREE.Group(); details.name = 'SurfaceDetails';
  const mounts = createWindshieldMountPoints(spec);
  const colliders = new THREE.Group(); colliders.name = 'ColliderProxies';
  const cg = new THREE.BoxGeometry(spec.width, spec.height, 0.03); geometries.push(cg);
  const cm = new THREE.MeshBasicMaterial({ name: 'WindshieldColliderDebug', color: 0x33ff66, wireframe: true, visible: true }); cm.userData.assetOwned = true;
  const col = new THREE.Mesh(cg, cm); col.name = 'WindshieldColliderProxy'; col.position.z = 0.012; col.visible = false; col.userData = { collider: 'thin-box-convex', kind: 'static-sensor' };
  colliders.add(col);
  const debug = new THREE.Group(); debug.name = 'DebugHelpers'; debug.visible = false;
  const lp = loopOf(windowOutline(spec, DETAIL.LOD0)).map(p => new THREE.Vector3(p.x, p.y, 0.025));
  const lg = new THREE.BufferGeometry().setFromPoints(lp); geometries.push(lg);
  const lm = new THREE.LineBasicMaterial({ name: 'WindshieldDebugLine', color: 0xff00aa }); lm.userData.assetOwned = true;
  const outline = new THREE.LineLoop(lg, lm); outline.name = 'WindshieldDebugOutline'; debug.add(outline);
  const lod = createWindshieldLOD(spec, materials, quality, geometries, meshes, [glass, seals, frames]);
  root.add(glass, seals, frames, details, mounts, colliders, debug, lod);
  const state: WindshieldState = { spec, seed, quality, dirt: 0, damage: 'Clean', textures, materials, geometries, meshes, disposed: false, applyTilt: opts.applyTilt ?? true };
  root.userData.windshield = state;
  root.userData.assetId = ASSET_ID;
  if (state.applyTilt) root.rotation.x = -THREE.MathUtils.degToRad(spec.tiltDeg);
  details.userData = { note: 'procedural dirt/scratch/crack textures live on the shared glass + detail materials', controller: 'setWindshieldDirtLevel / setWindshieldDamageState' };
  repaint(root);
  return root;
}

function repaint(root: THREE.Object3D) {
  const s = getState(root); if (!s.textures) return;
  const a = anchorTable(s.spec).find(x => x.name === 'WindshieldDamageOrigin')!;
  s.textures.repaint({ state: s.damage, dirt: s.dirt, quality: s.quality, seed: s.seed, spec: s.spec, damageOrigin: [a.position[0], a.position[1]] });
}
export function setWindshieldDirtLevel(root: THREE.Object3D, level: number) {
  if (!(level >= 0 && level <= 1)) throw new RangeError('dirt level must be 0..1');
  getState(root).dirt = level; repaint(root);
}
export function setWindshieldDamageState(root: THREE.Object3D, state: DamageState) {
  if (!DAMAGE_STATES.includes(state)) throw new RangeError(`invalid damage state ${state}`);
  const s = getState(root); s.damage = state;
  s.materials.glassDesktop.alphaTest = 0.5; repaint(root);
}
export function setWindshieldQualityLevel(root: THREE.Object3D, q: Quality) {
  if (q !== 'desktop' && q !== 'mobile') throw new RangeError(`invalid quality ${q}`);
  const s = getState(root);
  if (s.quality !== q) { s.quality = q; s.textures?.resize(q); }
  const glass = s.materials.glassFor(q);
  for (const l of ['LOD0', 'LOD1', 'LOD2'] as LodName[]) for (const m of s.meshes[l]) if (m.name.startsWith('WindshieldGlass')) m.material = glass;
  repaint(root);
}
export function getWindshieldTriangles(root: THREE.Object3D, lod: LodName): number {
  return getState(root).meshes[lod].reduce((n, m) => n + (m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3), 0);
}
export function geometryHash(root: THREE.Object3D): string {
  const s = getState(root), parts: Uint8Array[] = [];
  for (const l of ['LOD0', 'LOD1', 'LOD2'] as LodName[]) for (const m of [...s.meshes[l]].sort((a, b) => a.name < b.name ? -1 : 1)) {
    const g = m.geometry;
    for (const a of ['position', 'normal', 'uv'] as const) { const arr = g.attributes[a].array as Float32Array; parts.push(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)); }
    const ix = g.index!.array as Uint16Array | Uint32Array; parts.push(new Uint8Array(ix.buffer, ix.byteOffset, ix.byteLength));
  }
  const total = parts.reduce((n, p) => n + p.length, 0), all = new Uint8Array(total); let o = 0;
  for (const p of parts) { all.set(p, o); o += p.length; }
  return sha256(all);
}
export function disposeMegaRVWindshield(root: THREE.Object3D) {
  const s = root.userData.windshield as WindshieldState | undefined; if (!s || s.disposed) return;
  root.removeFromParent();
  for (const g of s.geometries) g.dispose();
  s.materials.dispose();
  (root.getObjectByName('WindshieldColliderProxy') as THREE.Mesh | null)?.material && ((root.getObjectByName('WindshieldColliderProxy') as THREE.Mesh).material as THREE.Material).dispose();
  (root.getObjectByName('WindshieldDebugOutline') as THREE.Line | null)?.material && ((root.getObjectByName('WindshieldDebugOutline') as THREE.Line).material as THREE.Material).dispose();
  s.textures?.dispose();
  s.disposed = true; root.userData.windshield = undefined;
}
void ({} as Side);
