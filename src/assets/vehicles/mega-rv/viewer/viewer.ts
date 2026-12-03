/**
 * Mega-RV Body Shell 預覽器（Three.js）。
 * 功能：Orbit、透視/正交、中性背景、棚拍光、自動旋轉、地面格線、座標軸、尺寸標註、線框、純灰、法線、UV Checker、
 * 碰撞代理、安裝錨點、LOD 切換、三角面/Draw Call/FPS、材質與貼圖統計。無景深、動態模糊或 Bloom。
 * 自動化介面：window.__viewer（供 Playwright 截圖）。
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createMegaRVBody, countTriangles, disposeMegaRVBody, setBodyLOD, updateBodyLOD, type LodName, type MegaRVBody } from '../body/index.ts';

type Mode = 'shaded' | 'wire' | 'gray' | 'normals' | 'uv';

const params = new URLSearchParams(location.search);
if (params.get('ui') === '0') document.body.classList.add('noui');

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const errors: string[] = [];
window.addEventListener('error', (e) => errors.push(String(e.message)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
const gl = renderer.getContext();

const scene = new THREE.Scene();
const bg = params.get('bg') ?? '#8c9298';
scene.background = new THREE.Color(bg);
const pmrem = new THREE.PMREMGenerator(renderer);
const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = envTex;
scene.environmentIntensity = 0.55;

const hemi = new THREE.HemisphereLight(0xffffff, 0x7a7e80, 0.55);
const key = new THREE.DirectionalLight(0xfff4e6, 2.1);
key.position.set(9, 14, 10);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.camera.left = -10; key.shadow.camera.right = 10; key.shadow.camera.top = 10; key.shadow.camera.bottom = -10;
key.shadow.camera.near = 1; key.shadow.camera.far = 50;
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
const fill = new THREE.DirectionalLight(0xdfe8ff, 0.7);
fill.position.set(-10, 6, -4);
const rim = new THREE.DirectionalLight(0xffffff, 0.5);
rim.position.set(-3, 8, -14);
const under = new THREE.DirectionalLight(0xffffff, 0);
under.position.set(0, -12, 2);
scene.add(hemi, key, fill, rim, under);

const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.ShadowMaterial({ opacity: 0.28 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
ground.name = 'GroundShadow';
const gridHelper = new THREE.GridHelper(40, 40, 0x555a5f, 0x777c81);
(gridHelper.material as THREE.Material).transparent = true;
(gridHelper.material as THREE.Material).opacity = 0.45;
const axes = new THREE.AxesHelper(3);
scene.add(ground, gridHelper, axes);

let asset: MegaRVBody = createMegaRVBody();
scene.add(asset.root);
asset.root.traverse((o) => {
  const m = o as THREE.Mesh;
  if (m.isMesh) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
});

/* ---------- 相機 ---------- */
const persp = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 400);
const ortho = new THREE.OrthographicCamera(-8, 8, 4.5, -4.5, 0.1, 400);
let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;
const controls = new OrbitControls(persp, renderer.domElement);
controls.enableDamping = false;
controls.target.set(0, 1.5, 0);
persp.position.set(14, 6, 16);
controls.autoRotateSpeed = 1.2;

function resize(): void {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h, false);
  persp.aspect = w / h;
  persp.updateProjectionMatrix();
  setOrthoSize(orthoHalfH);
}
let orthoHalfH = 4.2;
function setOrthoSize(halfH: number): void {
  orthoHalfH = halfH;
  const aspect = window.innerWidth / window.innerHeight;
  ortho.left = -halfH * aspect;
  ortho.right = halfH * aspect;
  ortho.top = halfH;
  ortho.bottom = -halfH;
  ortho.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

interface ViewDef {
  type: 'persp' | 'ortho';
  pos: [number, number, number];
  target: [number, number, number];
  up?: [number, number, number];
  fov?: number;
  halfH?: number;
  near?: number;
}
export const VIEWS: Record<string, ViewDef> = {
  front: { type: 'ortho', pos: [0, 1.55, 60], target: [0, 1.55, 0], halfH: 2.4 },
  back: { type: 'ortho', pos: [0, 1.55, -60], target: [0, 1.55, 0], halfH: 2.4 },
  left: { type: 'ortho', pos: [-60, 1.55, 0], target: [0, 1.55, 0], halfH: 4.05 },
  right: { type: 'ortho', pos: [60, 1.55, 0], target: [0, 1.55, 0], halfH: 4.05 },
  top: { type: 'ortho', pos: [0, 60, 0], target: [0, 0, 0], up: [0, 0, 1], halfH: 6.6 },
  bottom: { type: 'ortho', pos: [0, -60, 0], target: [0, 0, 0], up: [0, 0, 1], halfH: 6.6 },
  front_left45: { type: 'persp', pos: [-13, 5.2, 15], target: [0, 1.5, 0.3], fov: 32 },
  front_right45: { type: 'persp', pos: [13, 5.2, 15], target: [0, 1.5, 0.3], fov: 32 },
  rear_left45: { type: 'persp', pos: [-13, 5.2, -15], target: [0, 1.5, -0.3], fov: 32 },
  rear_right45: { type: 'persp', pos: [13, 5.2, -15], target: [0, 1.5, -0.3], fov: 32 },
  interior_front: { type: 'persp', pos: [0, 1.75, -4.7], target: [0, 1.6, 5.2], fov: 72, near: 0.05 },
  interior_rear: { type: 'persp', pos: [0, 1.75, 4.2], target: [0, 1.5, -5.2], fov: 72, near: 0.05 },
  roof_deck: { type: 'persp', pos: [0.2, 4.6, -5.2], target: [-0.2, 2.9, 3.6], fov: 62, near: 0.05 },
  arch_closeup: { type: 'persp', pos: [3.9, 1.1, -4.1], target: [1.4, 0.65, -2.4], fov: 38, near: 0.05 },
  body_curve_closeup: { type: 'persp', pos: [4.6, 2.5, 8.0], target: [1.0, 2.0, 5.0], fov: 34, near: 0.05 },
};

function applyView(def: ViewDef): void {
  if (def.type === 'persp') {
    camera = persp;
    persp.fov = def.fov ?? 35;
    persp.near = def.near ?? 0.1;
    persp.up.set(...(def.up ?? [0, 1, 0]));
    persp.position.set(...def.pos);
    controls.object = persp;
    controls.target.set(...def.target);
    persp.lookAt(...def.target);
    persp.updateProjectionMatrix();
  } else {
    camera = ortho;
    setOrthoSize(def.halfH ?? 4);
    ortho.up.set(...(def.up ?? [0, 1, 0]));
    ortho.position.set(...def.pos);
    controls.object = ortho;
    controls.target.set(...def.target);
    ortho.lookAt(...def.target);
  }
  controls.update();
}

/* ---------- 顯示模式 ---------- */
const wireMat = new THREE.MeshBasicMaterial({ color: 0x1b1d20, wireframe: true });
const grayMat = new THREE.MeshStandardMaterial({ color: 0xb4b4b4, roughness: 0.85, metalness: 0 });
const normalMat = new THREE.MeshNormalMaterial();
function makeChecker(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    g.fillStyle = (x + y) % 2 ? '#f2f2f2' : '#2a6fdb';
    g.fillRect(x * 32, y * 32, 32, 32);
  }
  g.fillStyle = '#d33'; g.font = '20px sans-serif';
  for (let i = 0; i < 8; i++) g.fillText(String(i), i * 128 + 8, 22);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const checkerTex = makeChecker();
const uvMat = new THREE.MeshBasicMaterial({ map: checkerTex });
let mode: Mode = 'shaded';
let ghost = false;
function applyMode(m: Mode): void {
  mode = m;
  const alt: THREE.Material | null = m === 'wire' ? wireMat : m === 'gray' ? grayMat : m === 'normals' ? normalMat : m === 'uv' ? uvMat : null;
  asset.root.traverse((o) => {
    const me = o as THREE.Mesh;
    if (!me.isMesh) return;
    me.material = alt ?? asset.materials.atlas;
  });
  const gm = grayMat;
  gm.transparent = ghost;
  gm.opacity = ghost ? 0.22 : 1;
  gm.depthWrite = !ghost;
  gm.needsUpdate = true;
}

/* ---------- 尺寸標註 ---------- */
const dimGroup = new THREE.Group();
dimGroup.visible = false;
scene.add(dimGroup);
const dimLabels: { el: HTMLDivElement; at: THREE.Vector3 }[] = [];
function buildDims(): void {
  const mat = new THREE.LineBasicMaterial({ color: 0xffd23c, depthTest: false });
  const add = (a: THREE.Vector3, b: THREE.Vector3, text: string): void => {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, mat);
    l.renderOrder = 20;
    dimGroup.add(l);
    const el = document.createElement('div');
    el.className = 'dim';
    el.textContent = text;
    el.style.display = 'none';
    document.body.appendChild(el);
    dimLabels.push({ el, at: a.clone().add(b).multiplyScalar(0.5) });
  };
  add(new THREE.Vector3(-2.0, 0.02, -5.8), new THREE.Vector3(-2.0, 0.02, 5.8), '殼體長 11.60 m（包絡 12.00）');
  add(new THREE.Vector3(-1.4, 0.02, 6.4), new THREE.Vector3(1.4, 0.02, 6.4), '寬 2.80 m');
  add(new THREE.Vector3(2.1, 0, -6.2), new THREE.Vector3(2.1, 3.0, -6.2), '甲板高 3.00 m');
  add(new THREE.Vector3(0, 0.65, -6.4), new THREE.Vector3(0, 2.7, -6.4), '室內淨高 2.05 m');
  add(new THREE.Vector3(2.2, 0.0, 3.8), new THREE.Vector3(2.2, 0, -2.4), '軸距 6.20 m');
}
buildDims();

/* ---------- UI ---------- */
const ui = document.getElementById('ui')!;
const flags = { auto: false, grid: true, axes: true, colliders: false, mounts: false, wheels: false, dims: false, ghost: false };
const btns = new Map<string, HTMLButtonElement>();
function addBtn(parent: HTMLElement, id: string, label: string, fn: () => void): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = fn;
  parent.appendChild(b);
  btns.set(id, b);
}
function section(t: string): HTMLElement {
  const h = document.createElement('h3');
  h.textContent = t;
  ui.appendChild(h);
  const d = document.createElement('div');
  ui.appendChild(d);
  return d;
}
function syncUi(): void {
  for (const [k, b] of btns) {
    const on = k.startsWith('mode:') ? mode === k.slice(5) : k.startsWith('lod:') ? (asset.forcedLod ?? 'auto') === k.slice(4) : k.startsWith('cam:') ? (camera === ortho ? 'ortho' : 'persp') === k.slice(4) : Boolean((flags as Record<string, boolean>)[k]);
    b.classList.toggle('on', on);
  }
}
{
  const s1 = section('顯示');
  for (const [m, l] of [['shaded', '材質'], ['wire', '線框'], ['gray', '純灰'], ['normals', '法線'], ['uv', 'UV Checker']] as const) addBtn(s1, `mode:${m}`, l, () => { applyMode(m); syncUi(); });
  const s2 = section('相機');
  addBtn(s2, 'cam:persp', '透視', () => { camera = persp; controls.object = persp; syncUi(); });
  addBtn(s2, 'cam:ortho', '正交', () => { camera = ortho; controls.object = ortho; ortho.position.copy(persp.position); ortho.lookAt(controls.target); syncUi(); });
  addBtn(s2, 'auto', '自動旋轉', () => { flags.auto = !flags.auto; controls.autoRotate = flags.auto; syncUi(); });
  const s3 = section('疊加');
  const tog = (k: keyof typeof flags, l: string): void => addBtn(s3, k, l, () => { flags[k] = !flags[k]; applyFlags(); syncUi(); });
  tog('grid', '格線'); tog('axes', '座標軸'); tog('dims', '尺寸'); tog('colliders', '碰撞代理'); tog('mounts', '安裝錨點'); tog('wheels', '輪拱間隙'); tog('ghost', '半透明車殼');
  const s4 = section('LOD');
  addBtn(s4, 'lod:auto', '自動', () => { setBodyLOD(asset, null); applyMode(mode); syncUi(); });
  for (const l of ['LOD0', 'LOD1', 'LOD2'] as LodName[]) addBtn(s4, `lod:${l}`, l, () => { setBodyLOD(asset, l); applyMode(mode); syncUi(); });
  const s5 = section('視角');
  for (const k of Object.keys(VIEWS)) addBtn(s5, `view:${k}`, k, () => applyView(VIEWS[k]!));
}
const statsEl = document.createElement('div');
statsEl.id = 'stats';
ui.appendChild(statsEl);

function applyFlags(): void {
  gridHelper.visible = flags.grid;
  axes.visible = flags.axes;
  dimGroup.visible = flags.dims;
  for (const l of dimLabels) l.el.style.display = flags.dims ? 'block' : 'none';
  asset.colliders.visible = flags.colliders;
  asset.mountDebug.group.visible = flags.mounts;
  asset.wheelDebug.group.visible = flags.wheels;
  ghost = flags.ghost;
  applyMode(mode);
}

/* ---------- 迴圈 ---------- */
let frames = 0;
let fps = 0;
let lastT = performance.now();
let acc = 0;
const tmp = new THREE.Vector3();
function visibleTriangles(): number {
  let t = 0;
  asset.root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let v = true;
    for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q.name === 'DebugHelpers' || q.name === 'Colliders') return;
    let p: THREE.Object3D | null = o;
    while (p) { if (!p.visible) { v = false; break; } p = p.parent; }
    if (v) t += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position!.count) / 3;
  });
  return t;
}
function updateStats(): void {
  const mem = renderer.info.memory;
  const tex = asset.textures;
  statsEl.textContent = [
    `LOD: ${asset.currentLod}${asset.forcedLod ? ' (鎖定)' : ' (自動)'}`,
    `Triangles: ${Math.round(visibleTriangles())}  (LOD0 ${Math.round(countTriangles(asset.body))})`,
    `Draw calls: ${renderer.info.render.calls}`,
    `FPS: ${fps.toFixed(0)}`,
    `材質: ${asset.materials.list().length}  貼圖: 3 × ${tex.size}²`,
    `GL 幾何: ${mem.geometries}  GL 貼圖: ${mem.textures}`,
    `錯誤: ${errors.length}  GL err: ${gl.getError()}`,
  ].join('\n');
}
function loop(): void {
  const now = performance.now();
  acc += now - lastT;
  lastT = now;
  frames++;
  if (acc > 500) { fps = (frames * 1000) / acc; frames = 0; acc = 0; }
  controls.update();
  updateBodyLOD(asset, camera);
  if (mode !== 'shaded') applyMode(mode);
  renderer.render(scene, camera);
  for (const l of dimLabels) {
    if (!flags.dims) continue;
    tmp.copy(l.at).project(camera);
    l.el.style.left = `${((tmp.x + 1) / 2) * window.innerWidth}px`;
    l.el.style.top = `${((1 - tmp.y) / 2) * window.innerHeight}px`;
  }
  updateStats();
  requestAnimationFrame(loop);
}
resize();
applyView(VIEWS.front_right45!);
applyFlags();
syncUi();
requestAnimationFrame(loop);

function analyzeFrame(): { mean: number; std: number } {
  const c = document.createElement('canvas');
  c.width = 96; c.height = 54;
  const g = c.getContext('2d')!;
  g.drawImage(renderer.domElement, 0, 0, 96, 54);
  const d = g.getImageData(0, 0, 96, 54).data;
  let sum = 0, sq = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { const l = 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!; sum += l; sq += l * l; }
  const mean = sum / n;
  return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
}

/* ---------- 自動化介面 ---------- */
interface ShotState { view: string; mode?: Mode; colliders?: boolean; mounts?: boolean; ghost?: boolean; wheels?: boolean; dims?: boolean; lod?: LodName | null; grid?: boolean; axes?: boolean }
(window as unknown as { __viewer: unknown }).__viewer = {
  views: Object.keys(VIEWS),
  errors,
  async ready(): Promise<boolean> {
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    return true;
  },
  async set(s: ShotState): Promise<Record<string, unknown>> {
    Object.assign(flags, { colliders: s.colliders ?? false, mounts: s.mounts ?? false, ghost: s.ghost ?? false, wheels: s.wheels ?? false, dims: s.dims ?? false, grid: s.grid ?? true, axes: s.axes ?? true });
    controls.autoRotate = false;
    setBodyLOD(asset, s.lod === undefined ? 'LOD0' : s.lod);
    mode = s.mode ?? 'shaded';
    applyFlags();
    applyView(VIEWS[s.view]!);
    under.intensity = s.view === 'bottom' ? 2.4 : 0; // 底視圖補光（下方光源）
    syncUi();
    for (let i = 0; i < 4; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    renderer.render(scene, camera);
    const an = analyzeFrame();
    const box = new THREE.Box3().setFromObject(asset.body);
    let inView = true;
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      tmp.set(x, y, z).project(camera);
      if (Math.abs(tmp.x) > 1 || Math.abs(tmp.y) > 1) inView = false;
    }
    return {
      meanLuma: an.mean, lumaStd: an.std, bodyFullyInView: inView,
      view: s.view, mode, lod: asset.currentLod, triangles: Math.round(visibleTriangles()), drawCalls: renderer.info.render.calls,
      glError: gl.getError(), runtimeErrors: errors.length, canvas: [renderer.domElement.width, renderer.domElement.height],
      textures: 3, textureSize: asset.textures.size, webglLost: gl.isContextLost(),
    };
  },
  info(): Record<string, unknown> {
    return { triangles: Math.round(visibleTriangles()), drawCalls: renderer.info.render.calls, fps, errors: errors.length };
  },
  dispose(): void {
    disposeMegaRVBody(asset);
  },
  rebuild(): void {
    disposeMegaRVBody(asset);
    asset = createMegaRVBody();
    scene.add(asset.root);
    applyFlags();
  },
};
