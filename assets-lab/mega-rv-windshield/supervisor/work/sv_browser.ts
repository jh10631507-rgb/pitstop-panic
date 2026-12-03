import * as THREE from 'three';
import * as W from '../../src/index.ts';
const res: any = {};
const mk = (env: boolean) => {
  const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 360;
  const r = new THREE.WebGLRenderer({ canvas, antialias: false }); const sc = new THREE.Scene(); const cam = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 100); cam.position.set(0, 0, 3.2); cam.lookAt(0, 0, 0);
  if (env) { const pm = new THREE.PMREMGenerator(r); const es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(5, 16, 8), new THREE.MeshBasicMaterial({ color: 0x88aacc, side: THREE.BackSide }))); sc.environment = pm.fromScene(es).texture; pm.dispose(); }
  return { r, sc, cam };
};
const errs = (r: THREE.WebGLRenderer) => { const gl = r.getContext(); const c: number[] = []; let e; while ((e = gl.getError()) !== gl.NO_ERROR && c.length < 8) c.push(e); return c; };
// 1. GL errors with NO scene.environment (a game scene may not set one): desktop quality, 3 frames, both quality levels
for (const q of ['desktop', 'mobile'] as const) {
  const { r, sc, cam } = mk(false); const root = W.createMegaRVWindshield({ seed: 1337, quality: q }); sc.add(root);
  const codes: number[] = []; for (let i = 0; i < 3; i++) { r.render(sc, cam); codes.push(...errs(r)); }
  res['glErrors_noEnv_' + q] = codes; W.disposeMegaRVWindshield(root); r.dispose();
}
// 1b. with a trivial stock transmission box and no env (is the sandbox claim true?)
{ const { r, sc, cam } = mk(false); const b = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshPhysicalMaterial({ transmission: 1 })); sc.add(b); const codes: number[] = []; for (let i = 0; i < 3; i++) { r.render(sc, cam); codes.push(...errs(r)); } res.glErrors_stockTransmissionBox_noEnv = codes; r.dispose(); }
// 2. dispose leak: 50 cycles incl. state/quality changes, counting renderer.info and scene.traverse resources myself
{
  const { r, sc, cam } = mk(true); r.render(sc, cam); const b0 = { g: r.info.memory.geometries, t: r.info.memory.textures, p: r.info.programs!.length };
  const progHist: number[] = [];
  const spyDisp = { geo: 0, tex: 0, mat: 0 };
  const og = THREE.BufferGeometry.prototype.dispose, ot = THREE.Texture.prototype.dispose, om = THREE.Material.prototype.dispose;
  THREE.BufferGeometry.prototype.dispose = function () { spyDisp.geo++; return og.call(this); }; THREE.Texture.prototype.dispose = function () { spyDisp.tex++; return ot.call(this); }; THREE.Material.prototype.dispose = function () { spyDisp.mat++; return om.call(this); };
  let created = { geo: 0, mat: 0 };
  for (let i = 0; i < 50; i++) { const root = W.createMegaRVWindshield({ seed: i }); sc.add(root); root.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) created.geo++; });
    W.setWindshieldDamageState(root, (['Dirty', 'Scratched', 'Cracked', 'Broken'] as const)[i % 4]); W.setWindshieldQualityLevel(root, i % 2 ? 'mobile' : 'desktop'); W.setWindshieldDirtLevel(root, (i % 10) / 10); r.render(sc, cam); W.disposeMegaRVWindshield(root); r.render(sc, cam); progHist.push(r.info.programs!.length); }
  const b1 = { g: r.info.memory.geometries, t: r.info.memory.textures, p: r.info.programs!.length };
  res.dispose = { before: b0, after: b1, programsHistory: progHist.filter((_, i) => i % 7 === 0), disposeCalls: spyDisp, sceneChildrenAfter: sc.children.length };
  THREE.BufferGeometry.prototype.dispose = og; THREE.Texture.prototype.dispose = ot; THREE.Material.prototype.dispose = om;
  // double-dispose safety
  const root = W.createMegaRVWindshield({ seed: 1 }); W.disposeMegaRVWindshield(root); let threw = false; try { W.disposeMegaRVWindshield(root); } catch { threw = true; } res.doubleDisposeThrows = threw; r.dispose();
}
// 3. dirt monotonicity + damage distinctness measured on the generated glass map (canvas pixels)
{
  const root = W.createMegaRVWindshield({ seed: 1337 }); const st = W.getState(root); const tex = st.textures!;
  const stat = (c: HTMLCanvasElement) => { const x = c.getContext('2d')!; const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0, a = 0; for (let i = 0; i < d.length; i += 4) { s += (d[i] + d[i + 1] + d[i + 2]) / 3; a += d[i + 3]; } return { lum: s / (d.length / 4), a: a / (d.length / 4), data: d }; };
  const maps = (): any => ({ map: tex.glassMap.image, alpha: tex.glassAlpha.image, rough: tex.glassRough.image });
  const dirtSeries: any[] = []; for (const l of [0, 0.25, 0.5, 0.75, 1]) { W.setWindshieldDirtLevel(root, l); const m = maps(); dirtSeries.push({ l, lumMap: stat(m.map).lum, lumRough: stat(m.rough).lum, lumAlpha: stat(m.alpha).lum }); }
  res.dirtSeries = dirtSeries;
  W.setWindshieldDirtLevel(root, 0.12);
  const per: any = {}; const base = stat(maps().map).data.slice(); const baseR = stat(maps().rough).data.slice(); const baseA = stat(maps().alpha).data.slice();
  const diffFrac = (a: Uint8ClampedArray, b: Uint8ClampedArray) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++; return n / (a.length / 4); };
  const snaps: any = {}; for (const s of W.DAMAGE_STATES) { W.setWindshieldDamageState(root, s); snaps[s] = { map: stat(maps().map).data.slice(), rough: stat(maps().rough).data.slice(), alpha: stat(maps().alpha).data.slice() }; }
  for (const s of W.DAMAGE_STATES) per[s] = { mapVsClean: diffFrac(snaps[s].map, snaps.Clean.map), roughVsClean: diffFrac(snaps[s].rough, snaps.Clean.rough), alphaVsClean: diffFrac(snaps[s].alpha, snaps.Clean.alpha) };
  const pair: any = {}; const S = W.DAMAGE_STATES; for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) pair[S[i] + '-' + S[j]] = +Math.max(diffFrac(snaps[S[i]].map, snaps[S[j]].map), diffFrac(snaps[S[i]].rough, snaps[S[j]].rough), diffFrac(snaps[S[i]].alpha, snaps[S[j]].alpha)).toFixed(5);
  res.damagePerState = per; res.damagePairwiseMaxFrac = pair; void base; void baseR; void baseA;
  // texture determinism (same seed => identical pixels)
  const hashTex = (seed: number) => { const r2 = W.createMegaRVWindshield({ seed }); const t = W.getState(r2).textures!; let h = 2166136261; for (const im of [t.glassMap.image, t.glassAlpha.image, t.glassRough.image, t.detailMap.image] as HTMLCanvasElement[]) { const d = im.getContext('2d')!.getImageData(0, 0, im.width, im.height).data; for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619) >>> 0; } W.disposeMegaRVWindshield(r2); return h; };
  res.textureHash = { s1337a: hashTex(1337), s1337b: hashTex(1337), s7: hashTex(7) };
  res.textureSizes = { desktop: tex.size }; W.setWindshieldQualityLevel(root, 'mobile'); res.textureSizes.mobile = tex.size;
  W.disposeMegaRVWindshield(root);
}
// 4. geometry hash across seeds / quality / damage (fit-critical geometry must not change)
{ const hs: any = {}; for (const [s, q, d] of [[1337, 'desktop', 'Clean'], [1337, 'mobile', 'Broken'], [5, 'desktop', 'Cracked']] as const) { const r2 = W.createMegaRVWindshield({ seed: s }); W.setWindshieldQualityLevel(r2, q); W.setWindshieldDamageState(r2, d); hs[`${s}/${q}/${d}`] = W.geometryHash(r2); W.disposeMegaRVWindshield(r2); } res.geomHashes = hs; }
// 5. anchors audit (independent)
{ const root = W.createMegaRVWindshield({ seed: 1337 }); root.updateMatrixWorld(true); const mp = root.getObjectByName('MountPoints')!; const rows: any[] = []; mp.children.forEach(o => { const u = o.userData; rows.push({ n: o.name, pos: o.position.toArray().map(v => +v.toFixed(4)), q: o.quaternion.toArray().map(v => +v.toFixed(4)), s: o.scale.toArray(), keys: ['id', 'position', 'quaternion', 'scale', 'orientation', 'asset', 'envelope'].filter(k => u[k] === undefined), prov: u.provisional, ro: u.readOnlyReference, env: u.envelope, orient: u.orientation, asset: u.asset }); }); res.anchors = rows; res.rootRotX = root.rotation.x * 180 / Math.PI; res.unnamed = (() => { const a: string[] = []; root.traverse(o => { if (!o.name && o !== root) a.push(o.type); }); return a; })(); }
// 6. draw calls / triangles per quality with transmission (isolated)
{ const { r, sc, cam } = mk(true); const root = W.createMegaRVWindshield({ seed: 1337 }); sc.add(root); const out: any = {}; for (const q of ['desktop', 'mobile'] as const) { W.setWindshieldQualityLevel(root, q); r.render(sc, cam); r.info.reset(); r.render(sc, cam); out[q] = { calls: r.info.render.calls, tris: r.info.render.triangles }; } res.render = out; r.dispose(); }
(window as any).__sv = res;
