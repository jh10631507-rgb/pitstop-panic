import * as THREE from 'three';
import * as W from '../src/index.ts';
import { createWorld, World } from './world.ts';
import { createProxyShell } from './proxy.ts';

type ViewName = 'o_front' | 'o_side' | 'o_top' | 'z_05' | 'z_2' | 'z_15' | '01_front' | '02_back' | '03_left' | '04_right' | '05_top' | '06_FL45' | '07_FR45' | '08_BL45' | '09_edge' | '10_divider' | '11_seal' | '12_install_front' | '13_install_FL45' | '14_fpv' | '16_desktop' | '17_mobile' | '18_wire' | '19_anchors' | '20_lod';
interface Mode { scene: 'standalone' | 'install' | 'fpv'; quality: W.Quality; night: boolean; dirt: number; damage: W.DamageState; wire: boolean; gray: boolean; uv: boolean; anchors: boolean; colliders: boolean; lod: 'auto' | 0 | 1 | 2; glass: boolean; seals: boolean; frames: boolean; lodCompare: boolean; debug: boolean; studio: boolean }
const defaults = (): Mode => ({ scene: 'standalone', quality: 'desktop', night: false, dirt: 0, damage: 'Clean', wire: false, gray: false, uv: false, anchors: false, colliders: false, lod: 'auto', glass: true, seals: true, frames: true, lodCompare: false, debug: false, studio: false });

const CENTER = new THREE.Vector3(0, 2.0, 0);
const canvas = document.getElementById('c') as HTMLCanvasElement;
const params = new URLSearchParams(location.search);
const SEED = Number(params.get('seed') ?? 1337);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0; renderer.outputColorSpace = THREE.SRGBColorSpace;
const errors: string[] = [];
window.addEventListener('error', e => errors.push(String(e.message)));
const origErr = console.error, origWarn = console.warn;
console.error = (...a: unknown[]) => { errors.push('console.error: ' + a.join(' ')); origErr(...a); };
console.warn = (...a: unknown[]) => { errors.push('console.warn: ' + a.join(' ')); origWarn(...a); };

const scene = new THREE.Scene();
const world: World = createWorld(renderer); world.group.userData.scene = scene; scene.add(world.group);
const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.02, 800);
let root: THREE.Group = W.createMegaRVWindshield({ seed: SEED });
root.position.copy(CENTER); scene.add(root);
const proxy = createProxyShell(W.DEFAULT_OPENING); proxy.group.position.copy(CENTER); proxy.group.rotation.x = root.rotation.x; proxy.group.visible = false; scene.add(proxy.group);
const mode: Mode = defaults();
let compare: THREE.Group[] = [];
const grayMat = new THREE.MeshStandardMaterial({ color: 0xb0b0b0, roughness: 0.8 });
let uvTex: THREE.CanvasTexture | null = null;
const anchorGroup = new THREE.Group(); anchorGroup.name = 'ViewerAnchors'; scene.add(anchorGroup);

const P = (x: number, y: number, z = 0) => root.localToWorld(new THREE.Vector3(x, y, z));
const hh = W.DEFAULT_OPENING.height / 2;
const EYE_LOCAL = new THREE.Vector3(...W.PROVISIONAL_DRIVER_EYE);

interface Cam { pos: THREE.Vector3; tgt: THREE.Vector3; fov: number; near?: number; far?: number }
function camFor(v: ViewName): Cam {
  const c = CENTER, d = 3.3;
  switch (v) {
    case '01_front': return { pos: c.clone().add(new THREE.Vector3(0, 0, d)), tgt: c, fov: 35 };
    case '02_back': return { pos: c.clone().add(new THREE.Vector3(0, 0, -d)), tgt: c, fov: 35 };
    case '03_left': return { pos: c.clone().add(new THREE.Vector3(d, 0, 0)), tgt: c, fov: 35 };
    case '04_right': return { pos: c.clone().add(new THREE.Vector3(-d, 0, 0)), tgt: c, fov: 35 };
    case '05_top': return { pos: c.clone().add(new THREE.Vector3(0, d + 0.5, 0.2)), tgt: c, fov: 35 };
    case '06_FL45': return { pos: c.clone().add(new THREE.Vector3(4.596, -1.0, 3.857)), tgt: c, fov: 35 }; // yaw 50 / dist 4.5 chosen by tools/tune_cam to match the reference FL framing
    case '07_FR45': return { pos: c.clone().add(new THREE.Vector3(-2.893, 0, 3.447)), tgt: c, fov: 35 };
    case '08_BL45': return { pos: c.clone().add(new THREE.Vector3(2.35, 0.25, -2.35)), tgt: c, fov: 35 };
    case 'o_front': return { near: 40, far: 800, pos: c.clone().add(new THREE.Vector3(0, 0, 60)), tgt: c, fov: 2.9 };
    case 'o_side': return { near: 40, far: 800, pos: c.clone().add(new THREE.Vector3(60, 0, 0)), tgt: c, fov: 2.9 };
    case 'o_top': return { near: 40, far: 800, pos: c.clone().add(new THREE.Vector3(0, 60, 0)), tgt: c, fov: 2.9 };
    case '09_edge': { const t = P(0.5, 0.48, 0.0248); return { pos: P(0.5, 0.54, 0.112), tgt: t, fov: 12 }; } // glass-only view (frame + seals hidden by the viewer toggle) of the top pane edge: the 7 mm edge wall next to a 10 mm ruler
    case '10_divider': { const t = P(0, 0.15, 0.01); return { pos: t.clone().add(new THREE.Vector3(0.22, 0.12, 0.42)), tgt: t, fov: 30 }; }
    case '11_seal': { const t = P(1.0, 0.40, 0.01); return { pos: t.clone().add(new THREE.Vector3(-0.18, 0.08, 0.42)), tgt: t, fov: 30 }; }
    case '12_install_front': return { pos: c.clone().add(new THREE.Vector3(0, 0.1, 4.6)), tgt: c.clone().add(new THREE.Vector3(0, -0.2, 0)), fov: 40 };
    case '13_install_FL45': return { pos: c.clone().add(new THREE.Vector3(3.3, 0.5, 3.3)), tgt: c.clone().add(new THREE.Vector3(0, -0.2, 0)), fov: 40 };
    case '14_fpv': { const e = EYE_LOCAL.clone().add(CENTER); return { pos: e, tgt: e.clone().add(new THREE.Vector3(0, -0.03, 10)), fov: 78 }; }
    case '16_desktop': case '17_mobile': return { pos: c.clone().add(new THREE.Vector3(1.9, 0.2, 2.9)), tgt: c, fov: 35 };
    case '18_wire': return { pos: c.clone().add(new THREE.Vector3(2.35, -0.2, 2.35)), tgt: c, fov: 35 };
    case 'z_05': case 'z_2': case 'z_15': { const t = P(0.0, 0.45, 0.03), d = v === 'z_05' ? 0.5 : v === 'z_2' ? 2 : 15; return { pos: P(0.12 * d / 2, 0.45 + 0.18 * d / 2, 0.03 + d), tgt: t, fov: v === 'z_15' ? 8 : 30, near: v === 'z_15' ? 5 : undefined }; }
    case '19_anchors': return { pos: c.clone().add(new THREE.Vector3(0, 0, d + 2.2)), tgt: c, fov: 40 };
    case '20_lod': return { pos: c.clone().add(new THREE.Vector3(0, 0.15, 11)), tgt: c, fov: 35 };
  }
}
function applyCamera(c: Cam) { camera.near = c.near ?? 0.02; camera.far = c.far ?? 800; camera.position.copy(c.pos); camera.fov = c.fov; camera.up.set(0, 1, 0); camera.lookAt(c.tgt); camera.updateProjectionMatrix(); }

function meshesOf(r: THREE.Object3D): THREE.Mesh[] { const o: THREE.Mesh[] = []; r.traverse(x => { const m = x as THREE.Mesh; if (m.isMesh && m.name.startsWith('Windshield') && !m.name.includes('Collider')) o.push(m); }); return o; }
const savedMat = new WeakMap<THREE.Mesh, THREE.Material>();
function applyMaterialModes(r: THREE.Object3D) {
  const st = W.getState(r);
  for (const m of meshesOf(r)) {
    if (!savedMat.has(m)) savedMat.set(m, m.material as THREE.Material);
    const orig = savedMat.get(m)!;
    m.material = mode.gray ? grayMat : orig;
  }
  for (const mat of [st.materials.glassDesktop, st.materials.glassMobile, st.materials.rubber, st.materials.metal, st.materials.trim]) {
    mat.wireframe = mode.wire;
    const mm = mat as THREE.MeshStandardMaterial;
    if (mode.uv) { if (!uvTex) uvTex = makeChecker(); (mat as any)._mapSave ??= { m: mm.map }; mm.map = uvTex; mm.needsUpdate = true; }
    else if ((mat as any)._mapSave) { mm.map = (mat as any)._mapSave.m ?? null; delete (mat as any)._mapSave; mm.needsUpdate = true; }
  }
  grayMat.wireframe = mode.wire;
  const g = r.getObjectByName('Glass'), s = r.getObjectByName('Seals'), f = r.getObjectByName('Frames');
  for (const lv of ['', '_LOD1', '_LOD2']) {
    for (const m of meshesOf(r)) {
      if (m.name.startsWith('WindshieldGlass')) m.userData.hide = !mode.glass;
      else if (m.name.startsWith('WindshieldRubberSeal')) m.userData.hide = !mode.seals;
      else m.userData.hide = !mode.frames;
    }
  }
  void g; void s; void f;
  for (const m of meshesOf(r)) m.layers.set(m.userData.hide ? 1 : 0);
}
function makeChecker() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d')!;
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#ffffff' : '#222'; g.fillRect(x * 16, y * 16, 16, 16); }
  g.fillStyle = '#e33'; g.fillRect(0, 0, 32, 32); g.fillStyle = '#3a3'; g.fillRect(224, 224, 32, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const LABEL_OFF: Record<string, [number, number]> = { WindshieldGlassMount_L: [0.0, 0.2], WindshieldGlassMount_R: [0.0, 0.2], WindshieldCenterDividerMount: [0, -0.22], WindshieldSealMount_L: [0, -0.07], WindshieldSealMount_R: [0, -0.07], WindshieldDamageOrigin: [0.05, -0.14], WindshieldCleaningOrigin: [0, 0.1], WindshieldMount: [0, 0.14], WiperMount_L: [0.05, 0.14], WiperMount_R: [-0.05, 0.14], MirrorMount_L: [-0.1, 0.12], MirrorMount_R: [0.1, 0.12] };
function rebuildAnchors() {
  anchorGroup.clear();
  if (!mode.anchors) return;
  root.updateMatrixWorld(true);
  const mp = root.getObjectByName('MountPoints')!;
  const sg = new THREE.SphereGeometry(0.022, 10, 8);
  for (const o of mp.children) {
    const u = o.userData, owned = u.asset === 'ASSET_002';
    const mat = new THREE.MeshBasicMaterial({ color: owned ? 0x22dd55 : 0xff9a20, depthTest: false }); mat.userData.viewer = true;
    const s = new THREE.Mesh(sg, mat); s.renderOrder = 999; const wp = new THREE.Vector3(); o.getWorldPosition(wp); s.position.copy(wp);
    const dir = new THREE.Vector3(...(u.orientation as [number, number, number])).transformDirection(root.matrixWorld);
    const ar = new THREE.ArrowHelper(dir, wp, 0.14, owned ? 0x22dd55 : 0xff9a20, 0.04, 0.025); (ar.line.material as THREE.Material).depthTest = false; (ar.cone.material as THREE.Material).depthTest = false; ar.renderOrder = 999;
    anchorGroup.add(s, ar);
    const off = LABEL_OFF[String(o.name)] ?? [0, 0.1]; const lb = label(String(o.name), wp.x, wp.y); lb.position.copy(wp).add(new THREE.Vector3(off[0], off[1], 0.05)); lb.scale.set(0.69, 0.086, 1); anchorGroup.add(lb);
  }
}
let compareExtras: THREE.Object3D[] = [];
let ruler: THREE.Mesh | null = null;
function setRuler(on: boolean) {
  if (ruler) { ruler.removeFromParent(); ruler.geometry.dispose(); const m = ruler.material as THREE.MeshBasicMaterial; m.map?.dispose(); m.dispose(); ruler = null; }
  if (!on) return;
  const c = document.createElement('canvas'); c.width = 600; c.height = 180; const g = c.getContext('2d')!; g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, 600, 180); g.fillStyle = '#111'; g.font = 'bold 44px sans-serif';
  for (let i = 0; i <= 10; i++) { g.fillRect(i * 59, 0, 4, i % 5 === 0 ? 100 : 60); if (i % 5 === 0) g.fillText(i + ' mm', Math.min(i * 59 + 8, 510), 160); }
  ruler = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.003).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c) }));
  const w = P(0.5, 0.489, 0.0248 - 0.0035 + 0.005); ruler.position.copy(w); ruler.quaternion.copy(root.getWorldQuaternion(new THREE.Quaternion()));
  scene.add(ruler); // 10 mm ruler along the glass normal (plane +z), face up, 0 mm at the back face of the glass
}
function clearCompare() {
  for (const c of compare) { W.disposeMegaRVWindshield(c); }
  compare = [];
  for (const o of compareExtras) { o.removeFromParent(); o.traverse(x => { const m = x as THREE.Mesh; if (m.isMesh || (x as THREE.Sprite).isSprite) { m.geometry?.dispose(); const mat = m.material as THREE.SpriteMaterial; mat.map?.dispose(); mat.dispose(); } }); }
  compareExtras = [];
}
function label(text: string, x: number, y: number) {
  const c = document.createElement('canvas'); c.width = 768; c.height = 96; const g = c.getContext('2d')!; let fs = 44; g.font = `bold ${fs}px sans-serif`; while (g.measureText(text).width > 740 && fs > 20) { fs -= 2; g.font = `bold ${fs}px sans-serif`; } const tw = g.measureText(text).width; g.fillStyle = '#000c'; g.fillRect(384 - tw / 2 - 14, 18, tw + 28, 64); g.fillStyle = '#fff'; g.textAlign = 'center'; g.fillText(text, 384, 64);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false })); sp.scale.set(2.4, 0.45, 1); sp.position.set(x, y, 0.5); sp.renderOrder = 10; return sp;
}
function setCompare(on: boolean) {
  clearCompare();
  root.visible = !on; mode.lodCompare = on;
  if (!on) return;
  [0, 1, 2].forEach((lv, i) => {
    const c = W.createMegaRVWindshield({ seed: SEED }); c.position.set((i - 1) * 3.0, CENTER.y, 0); scene.add(c);
    W.setWindshieldLOD(c, lv as 0 | 1 | 2); compare.push(c);
    const st = W.getState(c); for (const mat of [st.materials.glassDesktop, st.materials.rubber, st.materials.metal, st.materials.trim]) mat.wireframe = true;
    const lab = label(`LOD${lv}: ${W.getWindshieldTriangles(c, ('LOD' + lv) as 'LOD0' | 'LOD1' | 'LOD2')} tris`, (i - 1) * 3.0, CENTER.y - 1.1); scene.add(lab); compareExtras.push(lab);
  });
  const bd = new THREE.Mesh(new THREE.PlaneGeometry(10, 3.6), new THREE.MeshBasicMaterial({ color: 0x151b26 })); bd.position.set(0, CENTER.y, -1.2); scene.add(bd); compareExtras.push(bd);
}

function apply() {
  const st = W.getState(root);
  W.setWindshieldQualityLevel(root, mode.quality); W.setWindshieldDirtLevel(root, mode.dirt); W.setWindshieldDamageState(root, mode.damage);
  W.setWindshieldLOD(root, mode.lod);
  applyMaterialModes(root);
  scene.environment = mode.night ? world.envNight : world.envDay; scene.environmentIntensity = mode.night ? 0.7 : 1.0;
  world.group.visible = !mode.studio; scene.background = mode.studio ? new THREE.Color(0xd6dde2) : null; world.setNight(mode.night);
  scene.fog = new THREE.Fog(mode.night ? 0x070b16 : 0xcfe0ee, 80, 520);
  renderer.toneMappingExposure = mode.night ? 1.8 : 1.0;
  proxy.group.visible = mode.scene !== 'standalone';
  const cm = root.getObjectByName('WindshieldColliderProxy')!; cm.visible = mode.colliders;
  (root.getObjectByName('DebugHelpers') as THREE.Object3D).visible = mode.debug;
  rebuildAnchors();
  void st;
}
function setSize(w: number, h: number) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
function draw() {
  camera.layers.enable(0); camera.layers.disable(1);
  renderer.render(scene, camera);
}
function stats() {
  const info = renderer.info; const st = W.getState(root);
  const lodCur = (root.getObjectByName('LOD') as THREE.LOD).getCurrentLevel();
  const visible = meshesOf(root).filter(m => { let o: THREE.Object3D | null = m; while (o) { if (!o.visible) return false; o = o.parent; } return !m.userData.hide; });
  const tris = visible.reduce((n, m) => n + m.geometry.index!.count / 3, 0);
  return { frameTriangles: info.render.triangles, frameCalls: info.render.calls, windshieldTriangles: tris, windshieldMeshes: visible.length, lodLevel: lodCur, quality: st.quality, geometries: info.memory.geometries, textures: info.memory.textures, programs: info.programs?.length ?? 0 };
}
function glErrors(): number { const gl = renderer.getContext(); let n = 0; for (let i = 0; i < 8; i++) { if (gl.getError() !== gl.NO_ERROR) n++; else break; } return n; }

const api = {
  THREE, W, renderer, scene, camera, get root() { return root; }, errors,
  async show(view: ViewName, patch: Partial<Mode> = {}, size: [number, number] = [1920, 1080]) {
    Object.assign(mode, defaults(), patch);
    setSize(size[0], size[1]);
    if (view === '17_mobile') mode.quality = 'mobile';
    if (view === '18_wire') mode.wire = true;
    if (view === '19_anchors') { mode.anchors = true; mode.debug = true; mode.colliders = true; }
    if (view === '12_install_front' || view === '13_install_FL45') mode.scene = 'install';
    if (view === '14_fpv') mode.scene = 'fpv';
    if (view === '09_edge') { mode.seals = false; mode.frames = false; mode.studio = true; }
    if (view === '16_desktop' || view === '17_mobile') mode.dirt = 0.3;
    if (view === '20_lod') { setCompare(true); } else setCompare(false);
    setRuler(view === '09_edge');
    apply(); root.updateMatrixWorld(true);
    applyCamera(camFor(view));
    camera.updateMatrixWorld(true);
    for (let i = 0; i < 3; i++) { draw(); await new Promise(r => requestAnimationFrame(() => r(null))); }
    draw();
    return { ...stats(), glErrors: glErrors(), errors: [...errors] };
  },
  mode, stats, setMode(p: Partial<Mode>) { Object.assign(mode, p); apply(); draw(); },
  isolatedDrawCalls(): { calls: number; triangles: number } {
    // render ONLY the windshield in a bare scene -> exact draw calls
    const s2 = new THREE.Scene(); s2.environment = scene.environment; const wasParent = root.parent; s2.add(root); root.updateMatrixWorld(true);
    renderer.info.reset(); renderer.render(s2, camera); const r = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    if (wasParent) wasParent.add(root); return r;
  },
  recreate(q?: W.Quality) { W.disposeMegaRVWindshield(root); root = W.createMegaRVWindshield({ seed: SEED, quality: q }); root.position.copy(CENTER); scene.add(root); apply(); },
  hash: () => W.geometryHash(root),
};
(window as any).__viewer = api;
setSize(1280, 720);

// -------- minimal UI (manual use) --------
const ui = document.getElementById('ui')!;
function btn(label: string, fn: () => void) { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { fn(); refresh(); }; ui.appendChild(b); return b; }
const hud = document.getElementById('hud')!;
function refresh() { apply(); const s = stats(); hud.textContent = `ASSET_002 | ${mode.scene} | ${mode.quality} | ${mode.night ? 'night' : 'day'} | dirt ${mode.dirt.toFixed(2)} | ${mode.damage} | LOD ${mode.lod} (cur ${s.lodLevel}) | tris ${s.windshieldTriangles} | meshes ${s.windshieldMeshes} | frame calls ${s.frameCalls} | PROVISIONAL opening (no ASSET_001)`; }
let orbit = { az: 0.6, el: 0.12, d: 4.2 };
function manualCam() { applyCamera({ pos: CENTER.clone().add(new THREE.Vector3(Math.sin(orbit.az) * Math.cos(orbit.el), Math.sin(orbit.el), Math.cos(orbit.az) * Math.cos(orbit.el)).multiplyScalar(orbit.d)), tgt: CENTER, fov: 35 }); }
if (!params.has('auto')) {
  btn('Standalone', () => (mode.scene = 'standalone')); btn('Install (proxy)', () => (mode.scene = 'install')); btn('FPV', () => (mode.scene = 'fpv'));
  btn('Desktop', () => (mode.quality = 'desktop')); btn('Mobile', () => (mode.quality = 'mobile'));
  btn('Day/Night', () => (mode.night = !mode.night)); btn('Dirt +', () => (mode.dirt = Math.min(1, mode.dirt + 0.25))); btn('Dirt −', () => (mode.dirt = Math.max(0, mode.dirt - 0.25)));
  for (const s of W.DAMAGE_STATES) btn(s, () => (mode.damage = s));
  btn('Wire', () => (mode.wire = !mode.wire)); btn('Gray', () => (mode.gray = !mode.gray)); btn('UV', () => (mode.uv = !mode.uv));
  btn('Anchors', () => (mode.anchors = !mode.anchors)); btn('Colliders', () => (mode.colliders = !mode.colliders)); btn('Glass on/off', () => (mode.glass = !mode.glass));
  btn('LOD auto', () => (mode.lod = 'auto')); btn('LOD0', () => (mode.lod = 0)); btn('LOD1', () => (mode.lod = 1)); btn('LOD2', () => (mode.lod = 2));
  btn('LOD compare', () => setCompare(!mode.lodCompare));
  let drag = false, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', e => { drag = true; lx = e.clientX; ly = e.clientY; });
  addEventListener('pointerup', () => (drag = false));
  addEventListener('pointermove', e => { if (!drag) return; orbit.az -= (e.clientX - lx) * 0.006; orbit.el = Math.max(-1.2, Math.min(1.4, orbit.el + (e.clientY - ly) * 0.006)); lx = e.clientX; ly = e.clientY; });
  canvas.addEventListener('wheel', e => { orbit.d = Math.max(0.5, Math.min(14, orbit.d * (1 + Math.sign(e.deltaY) * 0.1))); e.preventDefault(); }, { passive: false });
  const resize = () => setSize(innerWidth, innerHeight); addEventListener('resize', resize); resize();
  refresh();
  const loop = () => { if (mode.scene === 'fpv') applyCamera(camFor('14_fpv')); else manualCam(); draw(); requestAnimationFrame(loop); }; loop();
}
