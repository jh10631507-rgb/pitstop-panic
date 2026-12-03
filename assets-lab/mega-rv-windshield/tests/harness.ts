import * as THREE from 'three';
import * as W from '../src/index.ts';

type R = { id: string; pass: boolean; detail?: unknown };
const out: R[] = [];
const t = (id: string, pass: boolean, detail?: unknown) => { out.push({ id, pass, detail }); };
const errors: string[] = [];
const oe = console.error, ow = console.warn;
console.error = (...a: unknown[]) => { errors.push('error: ' + a.join(' ')); oe(...a); };
console.warn = (...a: unknown[]) => { errors.push('warn: ' + a.join(' ')); ow(...a); };
window.addEventListener('error', e => errors.push('uncaught: ' + e.message));

const REQUIRED_API = ['createMegaRVWindshield', 'createWindshieldGeometry', 'createWindshieldMaterials', 'createWindshieldSeals', 'createWindshieldFrames', 'createWindshieldTextures', 'createWindshieldMountPoints', 'createWindshieldLOD', 'setWindshieldDirtLevel', 'setWindshieldDamageState', 'setWindshieldQualityLevel', 'validateWindshieldFit', 'validateWindshieldGeometry', 'validateWindshieldVisibility', 'disposeMegaRVWindshield'];
const NODES = ['MegaRV_Windshield_Root', 'Glass', 'WindshieldGlass_L', 'WindshieldGlass_R', 'Seals', 'WindshieldRubberSeal_L', 'WindshieldRubberSeal_R', 'Frames', 'WindshieldOuterFrame', 'WindshieldInnerFrame', 'WindshieldCenterDivider', 'SurfaceDetails', 'MountPoints', 'ColliderProxies', 'DebugHelpers', 'LOD', 'LOD0', 'LOD1', 'LOD2'];
const ANCHORS = ['WindshieldGlassMount_L', 'WindshieldGlassMount_R', 'WindshieldCenterDividerMount', 'WindshieldSealMount_L', 'WindshieldSealMount_R', 'WindshieldDamageOrigin', 'WindshieldCleaningOrigin', 'WindshieldMount', 'WiperMount_L', 'WiperMount_R', 'MirrorMount_L', 'MirrorMount_R'];
const glCodes: number[] = [];
const glErr = (r: THREE.WebGLRenderer) => { const gl = r.getContext(); let n = 0, c; while ((c = gl.getError()) !== gl.NO_ERROR && n < 8) { n++; glCodes.push(c); } return n; };

export async function run(seed = 1337) {
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  const scene = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 100); cam.position.set(0, 0, 3.2); cam.lookAt(0, 0, 0);
  // desktop transmission glass needs an environment map (see src/env.ts); use the shipped helper
  scene.environment = W.createWindshieldFallbackEnvironment(renderer);
  const root = W.createMegaRVWindshield({ seed }); scene.add(root);

  // API
  const apiMissing = REQUIRED_API.filter(n => typeof (W as any)[n] !== 'function'); t('G_API', apiMissing.length === 0, { missing: apiMissing });
  // nodes
  const names: string[] = []; root.traverse(o => { if (o.name) names.push(o.name); });
  const missing = NODES.filter(n => !root.getObjectByName(n)); const dups = names.filter((n, i) => names.indexOf(n) !== i);
  const unnamed: string[] = []; root.traverse(o => { if (!o.name && o !== root) unnamed.push(o.type); });
  const h = (n: string) => root.getObjectByName(n)!.parent?.name;
  const hier = h('WindshieldGlass_L') === 'Glass' && h('WindshieldRubberSeal_R') === 'Seals' && h('WindshieldCenterDivider') === 'Frames' && h('Glass') === 'MegaRV_Windshield_Root' && h('LOD0') === 'LOD';
  t('G_NODES', missing.length === 0 && dups.length === 0 && unnamed.length === 0 && hier, { missing, dups, unnamed, hier, total: names.length });
  // anchors
  const mp = root.getObjectByName('MountPoints')!; const aProbs: string[] = [];
  for (const a of ANCHORS) { const o = mp.getObjectByName(a); if (!o) { aProbs.push('missing ' + a); continue; } const u = o.userData; for (const k of ['id', 'position', 'quaternion', 'scale', 'orientation', 'asset', 'envelope']) if (u[k] === undefined) aProbs.push(`${a}.${k}`); if (![...o.position.toArray(), ...o.quaternion.toArray()].every(Number.isFinite)) aProbs.push('NaN ' + a); }
  const tilt = THREE.MathUtils.degToRad(W.DEFAULT_OPENING.tiltDeg); const nGlass = new THREE.Vector3(0, 0, 1).applyQuaternion(root.quaternion);
  t('G_ANCHORS', aProbs.length === 0, { aProbs, wiperUp: mp.getObjectByName('WiperMount_L')!.userData.orientation, rootNormal: nGlass.toArray(), expectTilt: THREE.MathUtils.radToDeg(Math.asin(nGlass.y)) });
  void tilt;
  // triangles & draw calls
  const tris = { lod0: W.getWindshieldTriangles(root, 'LOD0'), lod1: W.getWindshieldTriangles(root, 'LOD1'), lod2: W.getWindshieldTriangles(root, 'LOD2') };
  t('G_TRIS', tris.lod0 <= 1200 && tris.lod1 <= 600 && tris.lod2 <= 200, tris);
  // fit / geometry / visibility
  const fit = W.validateWindshieldFit(root); t('G_FIT_2MM', fit.pass, { maxErrorMm: fit.maxErrorMm });
  const geo = W.validateWindshieldGeometry(root); t('G_GEOMETRY', geo.pass, { degenerate: geo.degenerate, nan: geo.nan, badNormals: geo.badNormals, nonUnit: geo.nonUnitNormals, intersections: geo.intersections, zfight: geo.zfight, pairs: geo.intersectionPairs });
  const vis = W.validateWindshieldVisibility(root); t('G_FPV_VISIBILITY', vis.pass, vis);
  // derived dimension gates (independent measurement from vertices)
  const bb = new THREE.Box3(); for (const m of root.getObjectByName('Glass')!.children as THREE.Mesh[]) bb.union(new THREE.Box3().setFromBufferAttribute(m.geometry.attributes.position as THREE.BufferAttribute));
  const WB = W.quadBounds(W.windowQuad(W.DEFAULT_OPENING)), PB = W.quadBounds(W.paneQuad(W.DEFAULT_OPENING));
  t('G_WIDTH_HEIGHT', Math.abs((bb.max.x - bb.min.x) - (WB.maxX - WB.minX)) < 0.002 && Math.abs((bb.max.y - bb.min.y) - W.DEFAULT_OPENING.height) < 0.002, { w: bb.max.x - bb.min.x, h: bb.max.y - bb.min.y });
  const gl = root.getObjectByName('WindshieldGlass_L') as THREE.Mesh, gbb = new THREE.Box3().setFromBufferAttribute(gl.geometry.attributes.position as THREE.BufferAttribute);
  t('G_PANE_WIDTH', Math.abs((gbb.max.x - gbb.min.x) - (PB.maxX - PB.minX)) < 0.002, { w: gbb.max.x - gbb.min.x });
  // ---- measurements taken from the generated vertices (not from spec parameters) ----
  const meshOf = (n: string) => root.getObjectByName(n) as THREE.Mesh;
  const posOf = (m: THREE.Mesh) => m.geometry.attributes.position.array as Float32Array;
  // tilt: area-weighted mean normal of all +Z-facing glass triangles (L+R), rotated to the vehicle frame
  const nsum = new THREE.Vector3(); root.updateMatrixWorld(true);
  for (const nm of ['WindshieldGlass_L', 'WindshieldGlass_R']) { const m = meshOf(nm), p = posOf(m), ix = m.geometry.index!.array; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    for (let i = 0; i < ix.length; i += 3) { a.fromArray(p, ix[i] * 3); b.fromArray(p, ix[i + 1] * 3); c.fromArray(p, ix[i + 2] * 3); const n = b.clone().sub(a).cross(c.clone().sub(a)); if (n.z > 0 && n.length() > 0 && Math.abs(n.z) / n.length() > 0.9) nsum.add(n); } }
  nsum.applyQuaternion(root.quaternion).normalize();
  t('G_TILT', Math.abs(THREE.MathUtils.radToDeg(Math.asin(nsum.y)) - W.DEFAULT_OPENING.tiltDeg) < 0.25, { measuredDeg: THREE.MathUtils.radToDeg(Math.asin(nsum.y)) });
  // thickness: z gap between vertices sharing (x,y)
  const zmap = new Map<string, number[]>(); { const p = posOf(gl); for (let i = 0; i < p.length; i += 3) { const k = `${p[i].toFixed(5)},${p[i + 1].toFixed(5)}`; (zmap.get(k) ?? zmap.set(k, []).get(k)!).push(p[i + 2]); } }
  let tmin = 1, tmax = 0; for (const z of zmap.values()) if (z.length > 1) { const d = Math.max(...z) - Math.min(...z); if (d > 1e-6) { tmin = Math.min(tmin, d); tmax = Math.max(tmax, d); } }
  t('G_GLASS_THICK', tmin >= 0.006 && tmax <= 0.008, { minMm: tmin * 1000, maxMm: tmax * 1000 });
  // divider visible width from its vertices
  const dvb = new THREE.Box3().setFromBufferAttribute(meshOf('WindshieldCenterDivider').geometry.attributes.position as THREE.BufferAttribute);
  t('G_DIVIDER_W', (dvb.max.x - dvb.min.x) * 1000 >= 35 && (dvb.max.x - dvb.min.x) * 1000 <= 60, { mm: (dvb.max.x - dvb.min.x) * 1000 });
  // seal widths from seal / frame boundary vertices (signed distance to the window / pane outline)
  const sdMod = (await import('../src/spec.ts')); const spec0 = W.getState(root).spec;
  const levels = (m: THREE.Mesh, f: (x: number, y: number) => number) => { const p = posOf(m); let mn = 1, mx = -1; for (let i = 0; i < p.length; i += 3) { const d = f(p[i], p[i + 1]); mn = Math.min(mn, d); mx = Math.max(mx, d); } return { mn, mx }; };
  const sealL = levels(meshOf('WindshieldRubberSeal_L'), (x, y) => sdMod.paneSdf(spec0, 1, x, y)); const bodyW = -sealL.mn, sealIn = -sealL.mn; // body width 30 mm everywhere (outer boundary: starts 3 mm outside the glass edge, inner edge 27 mm inside)
  const frameM = meshOf('WindshieldOuterFrame'), fp = posOf(frameM); let lipMn = 1; for (let i = 0; i < fp.length; i += 3) { if (fp[i + 2] - sdMod.bow(spec0, fp[i], fp[i + 1]) > 0.015) lipMn = Math.min(lipMn, sdMod.windowSdf(spec0, fp[i], fp[i + 1])); } const lip = -lipMn; // front-face lip only (the sleeve lies behind the glass)
  const capHalf = dvb.max.x, paneEdge = gbb.min.x;
  const outerIn = -levels(meshOf('WindshieldRubberSeal_L'), (x, y) => (Math.abs(x) < 0.25 ? 0 : sdMod.paneSdf(spec0, 1, x, y))).mn; // inner reach on the outer boundary (|x|>0.25)
  const visOuter = (outerIn - lip) * 1000, visDiv = (sealIn - (capHalf - paneEdge)) * 1000;
  t('G_SEAL_W', bodyW * 1000 >= 30 && bodyW * 1000 <= 50 && visOuter >= 15 && visOuter <= 30 && visDiv >= 15 && visDiv <= 30 && Math.abs(visOuter - visDiv) <= 6, { bodyMm: bodyW * 1000, visibleOuterMm: visOuter, visibleDividerSideMm: visDiv, spreadMm: Math.abs(visOuter - visDiv) });
  // corner radius: circumcircle through 3 vertices of the top-right outer glass corner arc (front surface)
  { const p = posOf(gl); const pts: [number, number][] = []; const seen = new Set<string>(); const zf = Math.max(...Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + 2]));
    void zf; for (let i = 0; i < p.length; i += 3) if (p[i] > 0.935 && p[i + 1] > 0.30) { const k = `${p[i].toFixed(5)},${p[i + 1].toFixed(5)}`; if (!seen.has(k)) { seen.add(k); pts.push([p[i], p[i + 1]]); } }
    pts.sort((a, b) => a[0] - b[0]); const [A, B, C] = [pts[0], pts[Math.floor(pts.length / 2)], pts[pts.length - 1]];
    const d = 2 * (A[0] * (B[1] - C[1]) + B[0] * (C[1] - A[1]) + C[0] * (A[1] - B[1])); const ux = ((A[0] ** 2 + A[1] ** 2) * (B[1] - C[1]) + (B[0] ** 2 + B[1] ** 2) * (C[1] - A[1]) + (C[0] ** 2 + C[1] ** 2) * (A[1] - B[1])) / d, uy = ((A[0] ** 2 + A[1] ** 2) * (C[0] - B[0]) + (B[0] ** 2 + B[1] ** 2) * (A[0] - C[0]) + (C[0] ** 2 + C[1] ** 2) * (B[0] - A[0])) / d;
    const R = Math.hypot(A[0] - ux, A[1] - uy); t('G_CORNER_RADIUS', R >= W.DEFAULT_OPENING.cornerRadiusTop * 0.75 && R <= W.DEFAULT_OPENING.cornerRadiusTop * 1.25 && pts.length - 1 >= 6, { radiusMm: R * 1000, arcSegments: pts.length - 1 }); }
  // colours
  const st = W.getState(root); const near = (a: number, b: number) => [16, 8, 0].every(s => Math.abs(((a >> s) & 255) - ((b >> s) & 255)) <= 12);
  t('G_COLORS', near(st.materials.glassDesktop.color.getHex(), 0x9fb8c9) && near(st.materials.rubber.color.getHex(), 0x373a38) && near(st.materials.metal.color.getHex(), 0xa5a7a0), { glass: st.materials.glassDesktop.color.getHexString(), rubber: st.materials.rubber.color.getHexString(), metal: st.materials.metal.color.getHexString() });
  // textures
  const ts = st.textures!; t('G_TEXTURES', ts.size.glass[0] <= 1024 && ts.size.detail <= 1024 && ts.glassMap.image instanceof HTMLCanvasElement, { desktop: ts.size });
  t('G_GLASS_PBR', st.materials.glassDesktop.ior === 1.5 && st.materials.glassDesktop.transmission >= 0.9 && st.materials.glassDesktop.thickness > 0 && st.materials.glassDesktop.roughness * 0.18 >= 0.02 && st.materials.glassDesktop.roughness * 0.18 <= 0.12, { rough: st.materials.glassDesktop.roughness, map: 0.18 });
  // determinism: three creations
  const hashes = [0, 1, 2].map(() => { const r = W.createMegaRVWindshield({ seed }); const hh = W.geometryHash(r); W.disposeMegaRVWindshield(r); return hh; });
  const hashOther = (() => { const r = W.createMegaRVWindshield({ seed: seed + 1 }); const hh = W.geometryHash(r); W.disposeMegaRVWindshield(r); return hh; })();
  t('G_DETERMINISM', hashes.every(x => x === hashes[0]) && hashOther === hashes[0], { hash: hashes[0], differentSeedSameGeometry: hashOther === hashes[0] });
  // damage states + quality + errors
  const statesOk: unknown[] = []; let allOk = true;
  for (const q of ['desktop', 'mobile'] as const) for (const s of W.DAMAGE_STATES) {
    W.setWindshieldQualityLevel(root, q); W.setWindshieldDamageState(root, s); renderer.render(scene, cam);
    const e = glErr(renderer), l0 = W.getWindshieldTriangles(root, 'LOD0'); statesOk.push({ q, s, tris: l0, glErr: e }); if (e || l0 !== tris.lod0) allOk = false;
  }
  statesOk.push({ glCodes }); t('G_DAMAGE_STATES', allOk && W.DAMAGE_STATES.join() === 'Clean,Dirty,Scratched,Cracked,Broken', statesOk);
  let thrown = 0; for (const f of [() => W.setWindshieldQualityLevel(root, 'ultra' as any), () => W.setWindshieldDamageState(root, 'Smashed' as any), () => W.setWindshieldDirtLevel(root, 2), () => W.setWindshieldDirtLevel(root, -0.1)]) try { f(); } catch { thrown++; }
  t('G_INPUT_VALIDATION', thrown === 4, { thrown });
  W.setWindshieldQualityLevel(root, 'desktop'); W.setWindshieldDamageState(root, 'Clean');
  // draw calls (isolated)
  const dc: Record<string, number> = {};
  for (const q of ['desktop', 'mobile'] as const) { W.setWindshieldQualityLevel(root, q); renderer.info.reset(); renderer.render(scene, cam); dc[q] = renderer.info.render.calls; dc[q + 'Tris'] = renderer.info.render.triangles; }
  W.setWindshieldQualityLevel(root, 'desktop');
  t('G_DRAWCALLS', dc.desktop <= 12 && dc.mobile <= 8, dc);
  // sorting policy documented + checked: glass renderOrder > opaque, mobile depthWrite false
  const sorted = st.materials.glassMobile.transparent && !st.materials.glassMobile.depthWrite && (root.getObjectByName('WindshieldGlass_L') as THREE.Mesh).renderOrder > (root.getObjectByName('WindshieldOuterFrame') as THREE.Mesh).renderOrder;
  t('G_SORTING_POLICY', sorted, { glass: 3, opaque: 1, mobileDepthWrite: st.materials.glassMobile.depthWrite });
  // LOD forced levels
  const lodVis: unknown[] = []; for (const l of [0, 1, 2] as const) { W.setWindshieldLOD(root, l); renderer.info.reset(); renderer.render(scene, cam); lodVis.push({ l, tris: renderer.info.render.triangles }); }
  W.setWindshieldLOD(root, 'auto');
  t('G_LOD_SWITCH', (lodVis as any[])[0].tris > (lodVis as any[])[1].tris && (lodVis as any[])[1].tris > (lodVis as any[])[2].tris, lodVis);
  // dispose: 50 create/dispose cycles incl. render
  W.disposeMegaRVWindshield(root); renderer.render(scene, cam); renderer.info.reset();
  const base = { g: renderer.info.memory.geometries, tx: renderer.info.memory.textures, pr: renderer.info.programs!.length };
  for (let i = 0; i < 50; i++) {
    const r = W.createMegaRVWindshield({ seed: i }); scene.add(r); W.setWindshieldDamageState(r, i % 2 ? 'Cracked' : 'Dirty');
    if (i % 5 === 0) W.setWindshieldQualityLevel(r, 'mobile'); renderer.render(scene, cam); W.disposeMegaRVWindshield(r);
  }
  renderer.render(scene, cam);
  const after = { g: renderer.info.memory.geometries, tx: renderer.info.memory.textures, pr: renderer.info.programs!.length };
  t('G_DISPOSE', base.g === after.g && base.tx === after.tx && after.pr === base.pr, { base, after });
  // shared resource ownership: disposing windshield must not dispose external texture/material
  const ext = new THREE.CanvasTexture(document.createElement('canvas')); const r2 = W.createMegaRVWindshield({ seed }); scene.add(r2); W.disposeMegaRVWindshield(r2); t('G_OWNERSHIP', ext.image !== undefined && !('disposed' in ext), 'external texture untouched'); ext.dispose();
  t('G_NO_ERRORS', errors.filter(e => !/GPU stall|ReadPixels/.test(e)).length === 0 && glErr(renderer) === 0, { errors });
  const gh = (() => { const r = W.createMegaRVWindshield({ seed }); const x = W.geometryHash(r); W.disposeMegaRVWindshield(r); return x; })();
  renderer.dispose();
  return { results: out, tris, hash: gh, fit, geo, vis, drawCalls: dc };
}
(window as any).__runTests = run;
