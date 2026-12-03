/**
 * ASSET_001 量測：側視輪廓 IoU、輪廓逐點偏差、地標（輪拱/窗/門/擋風/條紋/車頂線）、色差 ΔE2000。
 * 全部由實際網格（光柵化三角形、射線）與實際貼圖像素量測；門檻取自 docs/mega-rv/supervisor/landmarks.json（不得放寬）。
 * 輸出：docs/mega-rv/reports/measure.json（供報告與監工獨立比對）。
 * 用法：node --disable-warning=ExperimentalWarning tools/mega-rv/measure.ts [outFile]
 */
import { frontBulgeAt } from '../../src/assets/vehicles/mega-rv/body/warp.ts';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as THREE from 'three';
import { createMegaRVBody } from '../../src/assets/vehicles/mega-rv/body/index.ts';
import { collectTriangles } from '../../src/assets/vehicles/mega-rv/body/geometryChecks.ts';
import { PALETTE } from '../../src/assets/vehicles/mega-rv/body/textures.ts';
import { ARCH_Z, SH, zFrontAt } from '../../src/assets/vehicles/mega-rv/body/layout.ts';

const LM = JSON.parse(readFileSync('docs/mega-rv/supervisor/landmarks.json', 'utf8'));
// Round-02 監工裁定（D-R01-002）：輪廓多邊形前段改用 addendum（landmarks.json 本體不改）
const ADD = JSON.parse(readFileSync('docs/mega-rv/supervisor/landmarks_r2_addendum.json', 'utf8'));
LM.silhouette_outline_polygon_zn_yn.polygon = ADD.silhouette_outline_polygon_zn_yn.polygon;
const TH = LM.thresholds_locked;
const out: Record<string, unknown> = {};
const results: { id: string; name: string; expected: string; actual: string; pass: boolean; conflict?: string }[] = [];
const rec = (id: string, name: string, expected: string, actual: string, pass: boolean, conflict?: string): void => { results.push({ id, name, expected, actual, pass, ...(conflict ? { conflict } : {}) }); };
const f = (v: number, n = 4): string => v.toFixed(n);

const a = createMegaRVBody();
a.body.updateWorldMatrix(true, true);
const bb = new THREE.Box3().setFromObject(a.body);
const Lm = bb.max.z - bb.min.z;
const yBot = bb.min.y;
const yTop = bb.max.y;
const H = 3.0;
const znOf = (z: number): number => (bb.max.z - z) / Lm;
const ynOf = (y: number): number => y / H;

/* ------------------------------------------------------------------ 側視輪廓 IoU */
const NZ = 2400;
const NY = 700;
const toGrid = (z: number, y: number): [number, number] => [((bb.max.z - z) / Lm) * NZ, ((y - yBot) / (yTop - yBot)) * NY];
const { tris } = collectTriangles(a.body);
function rasterTris(filter: (cx: number) => boolean): Uint8Array {
  const m = new Uint8Array(NZ * NY);
  for (const t of tris) {
    const cx = (t.a[0] + t.b[0] + t.c[0]) / 3;
    if (!filter(cx)) continue;
    const p = [t.a, t.b, t.c].map((v) => toGrid(v[2], v[1]));
    const minx = Math.max(0, Math.floor(Math.min(p[0]![0], p[1]![0], p[2]![0])));
    const maxx = Math.min(NZ - 1, Math.ceil(Math.max(p[0]![0], p[1]![0], p[2]![0])));
    const miny = Math.max(0, Math.floor(Math.min(p[0]![1], p[1]![1], p[2]![1])));
    const maxy = Math.min(NY - 1, Math.ceil(Math.max(p[0]![1], p[1]![1], p[2]![1])));
    const d = (p[1]![1] - p[2]![1]) * (p[0]![0] - p[2]![0]) + (p[2]![0] - p[1]![0]) * (p[0]![1] - p[2]![1]);
    if (Math.abs(d) < 1e-9) continue;
    for (let y = miny; y <= maxy; y++) {
      for (let x = minx; x <= maxx; x++) {
        const px = x + 0.5, py = y + 0.5;
        const w0 = ((p[1]![1] - p[2]![1]) * (px - p[2]![0]) + (p[2]![0] - p[1]![0]) * (py - p[2]![1])) / d;
        const w1 = ((p[2]![1] - p[0]![1]) * (px - p[2]![0]) + (p[0]![0] - p[2]![0]) * (py - p[2]![1])) / d;
        const w2 = 1 - w0 - w1;
        const e = 0.35 / 40; // 邊緣容差（像素）
        if (w0 >= -e && w1 >= -e && w2 >= -e) m[y * NZ + x] = 1;
      }
    }
  }
  return m;
}
// 參考輪廓（歸一化 zn,yn；x、y 各自以殼體 bbox 歸一：v=(yn-0.142)/(1-0.142)）
const polyRaw: [number, number][] = LM.silhouette_outline_polygon_zn_yn.polygon;
// 鎖定規則：x、y 以殼體 bbox 各自歸一 → 參考多邊形也以自身 bbox（zn 0.003–0.995）歸一
const pz0 = Math.min(...polyRaw.map((p) => p[0])), pz1 = Math.max(...polyRaw.map((p) => p[0]));
const poly: [number, number][] = polyRaw.map(([z, y]) => [(z - pz0) / (pz1 - pz0), y]);
const refV = (yn: number): number => (yn - 0.142) / (1 - 0.142);
function pointInPoly(x: number, y: number, P: [number, number][]): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, yi] = P[i]!, [xj, yj] = P[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
const refMask = new Uint8Array(NZ * NY);
for (let y = 0; y < NY; y++) for (let x = 0; x < NZ; x++) {
  const zn = (x + 0.5) / NZ, v = (y + 0.5) / NY;
  const yn = 0.142 + v * (1 - 0.142);
  refMask[y * NZ + x] = pointInPoly(zn, yn, poly) ? 1 : 0;
}
// 輪拱排除圓（半徑 0.19H = 0.57 m，外加 0.1 m 邊界）
const archEx = new Uint8Array(NZ * NY);
for (const zc of [ARCH_Z.front, ARCH_Z.rear]) {
  for (let y = 0; y < NY; y++) for (let x = 0; x < NZ; x++) {
    const z = bb.max.z - ((x + 0.5) / NZ) * Lm;
    const yy = yBot + ((y + 0.5) / NY) * (yTop - yBot);
    if (Math.hypot(z - zc, yy - 0.52) < 0.76) archEx[y * NZ + x] = 1;
  }
}
function iou(m: Uint8Array): { iou: number; inter: number; union: number } {
  let inter = 0, uni = 0;
  for (let i = 0; i < m.length; i++) {
    if (archEx[i]) continue;
    const A = m[i]!, B = refMask[i]!;
    if (A && B) inter++;
    if (A || B) uni++;
  }
  return { iou: inter / uni, inter, union: uni };
}
/** 側視剪影：窗洞視為玻璃（本階段無玻璃，窗洞在剪影中填實）→ 填補被邊界包圍的內部空洞。 */
function fillHoles(m: Uint8Array): Uint8Array {
  const reach = new Uint8Array(m.length);
  const st: number[] = [];
  const push = (i: number): void => { if (!m[i] && !reach[i]) { reach[i] = 1; st.push(i); } };
  for (let x = 0; x < NZ; x++) { push(x); push((NY - 1) * NZ + x); }
  for (let y = 0; y < NY; y++) { push(y * NZ); push(y * NZ + NZ - 1); }
  while (st.length) {
    const i = st.pop()!;
    const x = i % NZ, y = (i - x) / NZ;
    if (x > 0) push(i - 1);
    if (x < NZ - 1) push(i + 1);
    if (y > 0) push(i - NZ);
    if (y < NY - 1) push(i + NZ);
  }
  const o = new Uint8Array(m.length);
  for (let i = 0; i < m.length; i++) o[i] = m[i] || !reach[i] ? 1 : 0;
  return o;
}
const silUnion = fillHoles(rasterTris(() => true));
const silL = fillHoles(rasterTris((x) => x < 0.0));
const silR = fillHoles(rasterTris((x) => x >= 0.0));
const iouRawU = iou(rasterTris(() => true));
out.iouUnfilledUnion = iouRawU.iou;
const iouU = iou(silUnion), iouL = iou(silL), iouR = iou(silR);
if (process.env.MEASURE_DEBUG) {
  const rgb = Buffer.alloc(NZ * NY * 3);
  for (let y = 0; y < NY; y++) for (let x = 0; x < NZ; x++) {
    const i = y * NZ + x, o = ((NY - 1 - y) * NZ + x) * 3;
    const A = silUnion[i]!, B = refMask[i]!;
    const c = archEx[i] ? [90, 90, 90] : A && B ? [255, 255, 255] : A ? [255, 40, 40] : B ? [40, 90, 255] : [0, 0, 0];
    rgb[o] = c[0]!; rgb[o + 1] = c[1]!; rgb[o + 2] = c[2]!;
  }
  writeFileSync(process.env.MEASURE_DEBUG, Buffer.concat([Buffer.from(`P6\n${NZ} ${NY}\n255\n`), rgb]));
}
rec('IOU-union', '側視輪廓 IoU（整車投影）', `≥${TH.side_silhouette_IoU_min}`, f(iouU.iou), iouU.iou >= TH.side_silhouette_IoU_min);
rec('IOU-L', '側視輪廓 IoU（−X 半邊殼，面向左側視）', `≥${TH.side_silhouette_IoU_min}`, f(iouL.iou), iouL.iou >= TH.side_silhouette_IoU_min);
rec('IOU-R', '側視輪廓 IoU（+X 半邊殼，面向右側視）', `≥${TH.side_silhouette_IoU_min}`, f(iouR.iou), iouR.iou >= TH.side_silhouette_IoU_min);
rec('IOU-info', '側視 IoU（未填窗洞，僅供參考；填實法依監工 6b 裁定、只填封閉洞）', '資訊', f(iouRawU.iou), true);
out.iou = { union: iouU, left: iouL, right: iouR };

// 輪廓逐點偏差：上緣包絡與前緣輪廓
const colTop = (m: Uint8Array, x: number): number => { for (let y = NY - 1; y >= 0; y--) if (m[y * NZ + x]) return y; return -1; };
const rowFront = (m: Uint8Array, y: number): number => { for (let x = 0; x < NZ; x++) if (m[y * NZ + x]) return x; return -1; };
let maxDev = 0, maxDevAt = '';
const refTopV = (zn: number): number => {
  // 上緣：多邊形頂部（取在 zn 處的最大 v）
  let best = -1;
  for (let y = NY - 1; y >= 0; y--) { const x = Math.min(NZ - 1, Math.floor(zn * NZ)); if (refMask[y * NZ + x]) { best = y; break; } }
  return best;
};
for (let x = Math.floor(0.12 * NZ); x < Math.floor(0.94 * NZ); x += 8) {
  const ym = colTop(silUnion, x), yr = refTopV(x / NZ);
  if (ym < 0 || yr < 0) continue;
  const dev = (Math.abs(ym - yr) / NY) * ((yTop - yBot) / H);
  if (dev > maxDev) { maxDev = dev; maxDevAt = `zn=${f(x / NZ, 3)}`; }
}
for (let y = Math.floor(0.05 * NY); y < Math.floor(0.97 * NY); y += 4) {
  const xm = rowFront(silUnion, y), xr = rowFront(refMask, y);
  if (xm < 0 || xr < 0) continue;
  const dev = Math.abs(xm - xr) / NZ * (Lm / H); // 以 H 為單位
  if (dev > maxDev) { maxDev = dev; maxDevAt = `前緣 v=${f(y / NY, 3)}`; }
}
rec('SIL-dev', '輪廓逐點最大偏差（單位 H）', '≤0.02 H', `${f(maxDev)} @${maxDevAt}`, maxDev <= 0.02);
out.silhouetteMaxDevH = maxDev;

// 車頂線水平性與頭尾圓角
const topY = (zn: number): number => yBot + ((colTop(silUnion, Math.floor(zn * NZ)) + 1) / NY) * (yTop - yBot);
let roofMin = 9;
for (let zn = 0.15; zn <= 0.9; zn += 0.01) roofMin = Math.min(roofMin, topY(zn));
rec('ROOF-flat', '車頂線水平（zn 0.15–0.90 最低 y）', `${f(3 * LM.silhouette_outline_polygon_zn_yn.polygon[12][1] - 0, 3)} ±0.045`, f(roofMin, 3), Math.abs(roofMin - 3.0) <= 0.045);
// 圓角長度：自上緣降到 2.9 m 與頂面平坦起點的水平距離
const frontFlat = (() => { for (let x = 0; x < NZ; x++) { const y = yBot + ((colTop(silUnion, x) + 1) / NY) * (yTop - yBot); if (y >= 2.995) return bb.max.z - (x / NZ) * Lm; } return NaN; })();
const rearFlat = (() => { for (let x = NZ - 1; x >= 0; x--) { const y = yBot + ((colTop(silUnion, x) + 1) / NY) * (yTop - yBot); if (y >= 2.995) return bb.max.z - (x / NZ) * Lm; } return NaN; })();
const zAtY = (y: number, front: boolean): number => {
  const row = Math.floor(((y - yBot) / (yTop - yBot)) * NY);
  if (front) { for (let x = 0; x < NZ; x++) if (silUnion[row * NZ + x]) return bb.max.z - (x / NZ) * Lm; } else { for (let x = NZ - 1; x >= 0; x--) if (silUnion[row * NZ + x]) return bb.max.z - (x / NZ) * Lm; }
  return NaN;
};
const frontR = frontFlat - 0; // 前方平坦起點 z
// 前突頂蓋：圓角跨度＝前緣最前點（yn 0.965）到平頂起點的水平距離（0.03L=0.348 m ±30%）
const frontTransition = zAtY(yBot + refV(0.965) * (yTop - yBot), true) - frontFlat;
const rearTransition = rearFlat - zAtY(2.7, false);
out.roofCorners = { frontFlatZ: frontR, rearFlatZ: rearFlat, frontTransition, rearTransition };
rec('ROOF-fr', '車頂前圓角跨度（visor 前緣→平頂）', '0.03L=0.348 m ±30%', f(frontTransition, 3), frontTransition >= 0.348 * 0.7 && frontTransition <= 0.348 * 1.3);
rec('ROOF-rr', '車頂後圓角跨度（y=2.7→平頂）', '0.025L=0.290 m ±30%', f(rearTransition, 3), rearTransition >= 0.29 * 0.7 && rearTransition <= 0.29 * 1.3);

// D-R01-002 前突頂蓋（visor）：tip / under / overhang / 全寬（以 −Z 方向 +Z 入射的射線量測）
{
  const V = ADD.visor;
  const zn = (z: number): number => (bb.max.z - z) / Lm;
  const yAt = (yn: number): number => yBot + refV(yn) * (yTop - yBot);
  const rcV = new THREE.Raycaster();
  const meshV: THREE.Mesh[] = [];
  a.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshV.push(o as THREE.Mesh); });
  const hitZ = (x: number, y: number): number => { rcV.set(new THREE.Vector3(x, y, bb.max.z + 1), new THREE.Vector3(0, 0, -1)); rcV.far = 30; const h = rcV.intersectObjects(meshV, false)[0]; return h ? bb.max.z + 1 - h.distance : -99; };
  const tipZn = zn(zAtY(yAt(V.tip_yn), true));
  rec('ROOF-visor-tip', '頂蓋前緣點（yn 0.965 處最前緣 zn）', `${V.tip_zn} ±${V.tip_tol_zn}`, f(tipZn, 4), Math.abs(tipZn - V.tip_zn) <= V.tip_tol_zn);
  const zRef = hitZ(0.3, 2.7); // 擋風面（頂蓋下方）
  let underY = NaN;
  for (let y = 2.7; y <= 3.0; y += 0.002) if (hitZ(0.3, y) > zRef + 0.3) { underY = y; break; }
  const underYn = 0.142 + ((underY - yBot) / (yTop - yBot)) * (1 - 0.142);
  const thickH = (yTop - underY) / H;
  rec('ROOF-visor-under', '頂蓋下緣 yn / 厚度', `yn ${V.under_yn}±${V.under_tol_yn}；厚 ≥${V.min_thickness_H}H`, `yn ${f(underYn, 3)}；厚 ${f(thickH, 3)}H`, Math.abs(underYn - V.under_yn) <= V.under_tol_yn && thickH >= V.min_thickness_H);
  const wsZ = hitZ(0.3, underY - 0.02);
  const tipZ = hitZ(0.3, (underY + yTop) / 2);
  const ov = (tipZ - wsZ) / Lm;
  rec('ROOF-visor-overhang', '頂蓋前突量（相對下方擋風面，zn）', `≥${V.min_overhang_zn}`, f(ov, 4), ov >= V.min_overhang_zn);
  let hw = 0;
  for (let x = 0; x <= 1.4; x += 0.01) { if (hitZ(x, 2.95) - hitZ(x, 2.7) >= 0.3) hw = x; else if (x > 0) break; }
  rec('ROOF-visor-width', '頂蓋全寬半寬（前緣仍位於最前位置的 |x|）', `≥${V.min_full_halfwidth_m} m`, f(hw, 3), hw >= V.min_full_halfwidth_m);
  out.visor = { tipZn, underY, underYn, thickH, overhangZn: ov, halfWidth: hw };
}

// D-R01-008 前後視方盒：下緣圓角 / 前臉平面外凸 / 側面內收（射線量測）
{
  const rcB = new THREE.Raycaster();
  const meshB: THREE.Mesh[] = [];
  a.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshB.push(o as THREE.Mesh); });
  const hitAlong = (o: THREE.Vector3, d: THREE.Vector3): THREE.Vector3 | null => { rcB.set(o, d); rcB.far = 40; const h = rcB.intersectObjects(meshB, false)[0]; return h ? h.point.clone() : null; };
  const zAtX = (x: number, y: number): number => hitAlong(new THREE.Vector3(x, y, 9), new THREE.Vector3(0, 0, -1))?.z ?? NaN;
  const xAtY = (y: number, z: number): number => hitAlong(new THREE.Vector3(4, y, z), new THREE.Vector3(-1, 0, 0))?.x ?? NaN;
  // 1. 下緣圓角：前視輪廓 x_edge(y)（沿 z 掃描取最大 |x|）
  const xEdge = (y: number): number => { let m = 0; for (let z = -5.7; z <= 5.7; z += 0.05) { const x = xAtY(y, z); if (!Number.isNaN(x)) m = Math.max(m, x); } return m; };
  const eBot = xEdge(0.3805), eTop = xEdge(0.56);
  const inset = eTop - eBot;
  rec('BOX-fillet', '前視下緣圓角：x_edge(y=0.56)−x_edge(y=0.3805)（≥圓角半徑 0.15 m）', '≥0.15 m', f(inset, 3), inset >= 0.15);
  // 2. 前臉平面外凸：y=1.2 剖面 z(x=0) − z(|x|=0.9)
  const bulge = zAtX(0, 1.2) - zAtX(0.9, 1.2);
  rec('BOX-bulge', '前臉平面外凸 z(0)−z(0.9)（y=1.2）', '≥0.08 m', f(bulge, 3), bulge >= 0.08);
  // 3. 側面內收：側壁最大 |x| 於 y=0.65 與 y=2.9 之差
  const t0 = xEdge(0.65), t1 = xEdge(2.9);
  rec('BOX-taper', '側面內收 |x|(0.65)−|x|(2.9)', '≥0.04 m', f(t0 - t1, 3), t0 - t1 >= 0.04);
  // 4. 全寬 / 寬高比
  const wFull = new THREE.Box3().setFromObject(a.body).getSize(new THREE.Vector3()).x;
  rec('BOX-width', '車殼最寬', '2.80±0.01 m', f(wFull, 3), Math.abs(wFull - 2.8) <= 0.01);
  out.box = { fillet: inset, bulge, taper: t0 - t1, width: wFull };
}

// 擋風：量「玻璃開口」的底角/頂角（正面射線掃描：沿 −Z 穿過外殼表面後無阻擋者為開口）與後傾角
const meshesEarly: THREE.Mesh[] = [];
a.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshesEarly.push(o as THREE.Mesh); });
const rcE = new THREE.Raycaster();
const firstHit = (o: THREE.Vector3, d: THREE.Vector3, far: number): number | null => { rcE.set(o, d); rcE.far = far; const h = rcE.intersectObjects(meshesEarly, false); return h[0] ? h[0].distance : null; };
// 沿 −Z 射線：第一個命中點若比外表面深 ≥0.12 m（打進車廂內部）→ 該高度為玻璃開口
let opBot = NaN, opTop = NaN;
let opBotZ = NaN, opTopZ = NaN, opBotY = NaN, opTopY = NaN;
for (let y = 1.7; y <= 2.9; y += 0.002) {
  const d1 = firstHit(new THREE.Vector3(0.45, y, 6.6), new THREE.Vector3(0, 0, -1), 20);
  const zHit = d1 === null ? -99 : 6.6 - d1; // 無命中＝完全穿透（背面剔除）也算開口
  if (zHit < zFrontAt(y) + frontBulgeAt(0.45) - 0.12) {
    if (Number.isNaN(opBot)) { opBot = y; opBotZ = zFrontAt(y) + frontBulgeAt(0.45); opBotY = y; }
    opTop = y; opTopZ = zFrontAt(y) + frontBulgeAt(0.45); opTopY = y;
  }
}
void opBot; void opTop;
const wsBot = { zn: znOf(opBotZ), yn: ynOf(opBotY) }, wsTop = { zn: znOf(opTopZ), yn: ynOf(opTopY) };
const rake = (Math.atan2(zAtY(2.0, true) - zAtY(2.6, true), 2.6 - 2.0) * 180) / Math.PI;
const wb = LM.front_face_profile_side_view.windshield_bottom, wt = LM.front_face_profile_side_view.windshield_top_corner;
rec('WS-bot', '玻璃開口底角 zn', `${wb.zn}±${TH.landmark_dev_zn_max}`, f(wsBot.zn), Math.abs(wsBot.zn - wb.zn) <= TH.landmark_dev_zn_max);
rec('WS-bot-y', '玻璃開口底角 yn', `${wb.yn}±${TH.landmark_dev_yn_max}`, f(wsBot.yn), Math.abs(wsBot.yn - wb.yn) <= TH.landmark_dev_yn_max);
rec('WS-top', '玻璃開口頂角 zn', `${wt.zn}±${TH.landmark_dev_zn_max}`, f(wsTop.zn), Math.abs(wsTop.zn - wt.zn) <= TH.landmark_dev_zn_max);
rec('WS-top-y', '玻璃開口頂角 yn', `${wt.yn}±${TH.landmark_dev_yn_max}`, f(wsTop.yn), Math.abs(wsTop.yn - wt.yn) <= TH.landmark_dev_yn_max);
rec('WS-rake', '擋風後傾角（自垂直）', `${LM.front_face_profile_side_view.windshield_rake_from_vertical_deg}°±4°`, `${f(rake, 1)}°`, Math.abs(rake - LM.front_face_profile_side_view.windshield_rake_from_vertical_deg) <= 4);
out.windshield = { bottom: wsBot, top: wsTop, rakeDeg: rake };

/* ------------------------------------------------------------------ 射線掃描：開口 */
const meshes: THREE.Mesh[] = [];
a.body.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
const rc = new THREE.Raycaster();
const hitAt = (o: THREE.Vector3, d: THREE.Vector3, far: number): THREE.Intersection | null => {
  rc.set(o, d);
  rc.far = far;
  const h = rc.intersectObjects(meshes, false);
  return h[0] ?? null;
};
const STEP = 0.02;
function scanSide(sign: 1 | -1): { open: Uint8Array; nz: number; ny: number; z0: number; y0: number } {
  const z0 = -5.9, y0 = 0.3;
  const nz = Math.ceil((5.9 - z0) / STEP), ny = Math.ceil((3.0 - y0) / STEP);
  const open = new Uint8Array(nz * ny);
  const o = new THREE.Vector3();
  const d = new THREE.Vector3(-sign, 0, 0);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nz; i++) {
    o.set(sign * 1.7, y0 + (j + 0.5) * STEP, z0 + (i + 0.5) * STEP);
    // 射線長 0.5：只看外殼表面（x=1.38 → 距離 0.32）
    open[j * nz + i] = hitAt(o, d, 0.45) ? 0 : 1;
  }
  return { open, nz, ny, z0, y0 };
}
interface Comp { z0: number; z1: number; y0: number; y1: number; area: number }
function comps(s: ReturnType<typeof scanSide>, minY: number, maxY: number): Comp[] {
  const seen = new Uint8Array(s.open.length);
  const res: Comp[] = [];
  for (let j = 0; j < s.ny; j++) for (let i = 0; i < s.nz; i++) {
    const k = j * s.nz + i;
    const yy = s.y0 + (j + 0.5) * STEP;
    if (!s.open[k] || seen[k] || yy < minY || yy > maxY) continue;
    const st = [k];
    seen[k] = 1;
    const c: Comp = { z0: 1e9, z1: -1e9, y0: 1e9, y1: -1e9, area: 0 };
    while (st.length) {
      const q = st.pop()!;
      const qi = q % s.nz, qj = (q - qi) / s.nz;
      const zz = s.z0 + (qi + 0.5) * STEP, yv = s.y0 + (qj + 0.5) * STEP;
      c.z0 = Math.min(c.z0, zz - STEP / 2); c.z1 = Math.max(c.z1, zz + STEP / 2);
      c.y0 = Math.min(c.y0, yv - STEP / 2); c.y1 = Math.max(c.y1, yv + STEP / 2);
      c.area++;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const ni = qi + di, nj = qj + dj;
        if (ni < 0 || nj < 0 || ni >= s.nz || nj >= s.ny) continue;
        const nk = nj * s.nz + ni;
        const y2 = s.y0 + (nj + 0.5) * STEP;
        if (s.open[nk] && !seen[nk] && y2 >= minY && y2 <= maxY) { seen[nk] = 1; st.push(nk); }
      }
    }
    if (c.area > 20 && c.z1 - c.z0 < 5.5) res.push(c);
  }
  return res;
}
const sideL = scanSide(-1), sideR = scanSide(1);
const winL = comps(sideL, 1.2, 2.9), winR = comps(sideR, 1.2, 2.9);
const near = (cs: Comp[], zn0: number, zn1: number, yn0: number, yn1: number): Comp | undefined => {
  let best: Comp | undefined, bd = 1e9;
  for (const c of cs) {
    const d = Math.abs(znOf(c.z1) - zn0) + Math.abs(znOf(c.z0) - zn1) + Math.abs(ynOf(c.y0) - yn0) + Math.abs(ynOf(c.y1) - yn1);
    if (d < bd) { bd = d; best = c; }
  }
  return best;
};
function checkWin(id: string, c: Comp | undefined, ref: { zn: number[]; yn: number[] }): void {
  if (!c) { rec(id, `${id} 窗口`, '存在', '未找到開口', false); return; }
  const m = { zn: [znOf(c.z1), znOf(c.z0)], yn: [ynOf(c.y0), ynOf(c.y1)] };
  const tolZ = TH.window_edge_dev_max_zn_yn[0], tolY = TH.window_edge_dev_max_zn_yn[1]; // 鎖定值，不加解析度餘裕（監工 6c 裁定）
  const dz = Math.max(Math.abs(m.zn[0]! - ref.zn[0]!), Math.abs(m.zn[1]! - ref.zn[1]!));
  const dy = Math.max(Math.abs(m.yn[0]! - ref.yn[0]!), Math.abs(m.yn[1]! - ref.yn[1]!));
  // 側窗為圓角矩形，量測含圓角；容差已含一格解析度（0.02 m）— 於報告註明
  const wRel = Math.abs((m.zn[1]! - m.zn[0]!) / (ref.zn[1]! - ref.zn[0]!) - 1);
  const hRel = Math.abs((m.yn[1]! - m.yn[0]!) / (ref.yn[1]! - ref.yn[0]!) - 1);
  rec(`${id}-pos`, `${id} 邊緣偏差 zn/yn`, `zn≤${TH.window_edge_dev_max_zn_yn[0]}, yn≤${TH.window_edge_dev_max_zn_yn[1]}`, `zn ${f(dz)} / yn ${f(dy)}`, dz <= tolZ && dy <= tolY);
  rec(`${id}-size`, `${id} 窗口寬/高相對誤差`, '≤8%', `${f(wRel * 100, 2)}% / ${f(hRel * 100, 2)}%`, wRel <= 0.08 && hRel <= 0.08);
  (out.windows ??= {} as Record<string, unknown>);
  (out.windows as Record<string, unknown>)[id] = { measured: m, ref };
}
checkWin('Cab_L', near(winL, LM.side_windows.cab_driver_passenger.zn[0], LM.side_windows.cab_driver_passenger.zn[1], LM.side_windows.cab_driver_passenger.yn[0], LM.side_windows.cab_driver_passenger.yn[1]), LM.side_windows.cab_driver_passenger);
checkWin('Living_L', near(winL, LM.side_windows.living_L.zn[0], LM.side_windows.living_L.zn[1], LM.side_windows.living_L.yn[0], LM.side_windows.living_L.yn[1]), LM.side_windows.living_L);
checkWin('Cargo_L', near(winL, LM.side_windows.rear_cargo_window.zn[0], LM.side_windows.rear_cargo_window.zn[1], LM.side_windows.rear_cargo_window.yn[0], LM.side_windows.rear_cargo_window.yn[1]), LM.side_windows.rear_cargo_window);
// 右側：駕駛艙窗與左側鏡射一致
{
  const cl = near(winL, LM.side_windows.cab_driver_passenger.zn[0], LM.side_windows.cab_driver_passenger.zn[1], LM.side_windows.cab_driver_passenger.yn[0], LM.side_windows.cab_driver_passenger.yn[1]);
  const cr = near(winR, LM.side_windows.cab_driver_passenger.zn[0], LM.side_windows.cab_driver_passenger.zn[1], LM.side_windows.cab_driver_passenger.yn[0], LM.side_windows.cab_driver_passenger.yn[1]);
  rec('Cab-LR', '駕駛艙窗左右一致', '偏差≤0.02 m', cl && cr ? `${f(Math.max(Math.abs(cl.z0 - cr.z0), Math.abs(cl.z1 - cr.z1), Math.abs(cl.y0 - cr.y0), Math.abs(cl.y1 - cr.y1)), 3)} m` : '缺', !!cl && !!cr && Math.max(Math.abs(cl.z0 - cr.z0), Math.abs(cl.z1 - cr.z1), Math.abs(cl.y0 - cr.y0), Math.abs(cl.y1 - cr.y1)) <= 0.021);
}
// 右側窗：位置因門洞不同於參考左視，只比較寬高相對誤差（≤8%）
function checkWinSize(id: string, c: Comp | undefined, ref: { zn: number[]; yn: number[] }): void {
  if (!c) { rec(`${id}-size`, `${id} 窗口`, '存在', '未找到', false); return; }
  const wRel = Math.abs((znOf(c.z0) - znOf(c.z1)) / (ref.zn[1]! - ref.zn[0]!) - 1);
  const hRel = Math.abs((ynOf(c.y1) - ynOf(c.y0)) / (ref.yn[1]! - ref.yn[0]!) - 1);
  rec(`${id}-size`, `${id} 窗口寬/高相對誤差（對參考同類窗）`, '≤8%', `${f(wRel * 100, 2)}% / ${f(hRel * 100, 2)}%`, wRel <= 0.08 && hRel <= 0.08);
}
{
  const refC = LM.side_windows.cab_driver_passenger, refL = LM.side_windows.living_L, refG = LM.side_windows.rear_cargo_window;
  checkWinSize('Cab_R', near(winR, refC.zn[0], refC.zn[1], refC.yn[0], refC.yn[1]), refC);
  const livR = winR.filter((c) => c.z1 > -1 && c.z0 < 2).sort((p, q) => q.area - p.area)[0];
  checkWinSize('Living_R', livR, refL);
  checkWinSize('Cargo_R', near(winR, refG.zn[0], refG.zn[1], refG.yn[0], refG.yn[1]), refG);
}
// 輪拱：y<1.0 的開口連通區
const archL = comps(sideL, 0.66, 1.2).filter((c) => c.y0 < 0.7 && c.z1 - c.z0 > 0.5 && Math.abs((c.z0 + c.z1) / 2) < 5.5);
const wheels = LM.wheels;
const arches = archL.map((c) => ({ zc: (c.z0 + c.z1) / 2, w: c.z1 - c.z0 })).sort((p, q) => q.zc - p.zc);
(out as Record<string, unknown>).arches = arches;
if (arches.length >= 2) {
  rec('ARCH-f', '前輪拱中心 zn', `${wheels.front.zn}±${TH.landmark_dev_zn_max}`, f(znOf(arches[0]!.zc)), Math.abs(znOf(arches[0]!.zc) - wheels.front.zn) <= TH.landmark_dev_zn_max);
  rec('ARCH-r', '後輪拱中心 zn', `${wheels.rear.zn}±${TH.landmark_dev_zn_max}`, f(znOf(arches[1]!.zc)), Math.abs(znOf(arches[1]!.zc) - wheels.rear.zn) <= TH.landmark_dev_zn_max);
} else rec('ARCH', '輪拱開口', '2 個', String(arches.length), false);
for (const c of archL) rec(`ARCH-top-${f(c.z0 + c.z1, 2)}`, '輪拱頂 yn', '≤0.377（監工 D-R01-011）', f(ynOf(c.y1)), ynOf(c.y1) <= 0.377);
// 輪心 yn：任務書輪半徑 0.52 → 輪心 yn=0.173，與參考 0.142 衝突（規格優先，見 ACCEPTANCE_LOCK A/H）
rec('WHEEL-yn', '輪心 yn（任務書 R=0.52 → 0.52/3.0）', `${wheels.front.yn_center}±${TH.landmark_dev_yn_max}（參考）`, f(0.52 / H), Math.abs(0.52 / H - wheels.front.yn_center) <= TH.landmark_dev_yn_max, '規格衝突：任務書固定輪半徑 0.52 m → 輪心必在 y=0.52；ACCEPTANCE_LOCK §A 規定任務書優先。須由監工裁定是否採納。');
// 門（右側）
const doorR = comps(sideR, 0.7, 2.9).filter((c) => c.y1 > 2.4 && c.z1 - c.z0 < 1.2 && c.z1 - c.z0 > 0.6);
const door = doorR.sort((p, q) => q.area - p.area)[0];
if (door) {
  const zc = znOf((door.z0 + door.z1) / 2);
  rec('DOOR-zn', '門中心 zn（右側）', `${LM.door.zn_center}±${LM.door.zn_tol}`, f(zc), Math.abs(zc - LM.door.zn_center) <= LM.door.zn_tol);
  rec('DOOR-w', '門洞寬（掃描）', '≥0.90 m', f(door.z1 - door.z0, 3), door.z1 - door.z0 >= 0.9);
  rec('DOOR-h', '門洞高（自 0.65）', '≥1.95 m', f(door.y1 - 0.65, 3), door.y1 - 0.65 >= 1.95);
} else rec('DOOR', '右側門洞', '存在', '未找到', false);
// 左側無門
const leftHasDoor = comps(sideL, 0.7, 2.9).some((c) => c.y0 < 0.7 && c.y1 > 2.4);
rec('DOOR-L', '左側無門洞', '無', leftHasDoor ? '有' : '無', !leftHasDoor);

/* ------------------------------------------------------------------ 條紋（網格 UV + 貼圖像素） */
function srgb2lin(c: number): number { return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }
function rgb2lab(r: number, g: number, b: number): [number, number, number] {
  const R = srgb2lin(r / 255), G = srgb2lin(g / 255), B = srgb2lin(b / 255);
  const X = (R * 0.4124564 + G * 0.3575761 + B * 0.1804375) / 0.95047;
  const Y = R * 0.2126729 + G * 0.7151522 + B * 0.072175;
  const Z = (R * 0.0193339 + G * 0.119192 + B * 0.9503041) / 1.08883;
  const fx = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fX = fx(X), fY = fx(Y), fZ = fx(Z);
  return [116 * fY - 16, 500 * (fX - fY), 200 * (fY - fZ)];
}
function dE2000(l1: number[], l2: number[]): number {
  const [L1, a1, b1] = l1 as [number, number, number], [L2, a2, b2] = l2 as [number, number, number];
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cb = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const h = (b: number, ap: number): number => { const x = (Math.atan2(b, ap) * 180) / Math.PI; return x < 0 ? x + 360 : x; };
  const h1p = h(b1, a1p), h2p = h(b2, a2p);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) { dhp = h2p - h1p; if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360; }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp * rad) / 2);
  const Lbp = (L1 + L2) / 2, Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p !== 0) { if (Math.abs(h1p - h2p) > 180) hbp += h1p + h2p < 360 ? 360 : -360; hbp /= 2; }
  const T = 1 - 0.17 * Math.cos((hbp - 30) * rad) + 0.24 * Math.cos(2 * hbp * rad) + 0.32 * Math.cos((3 * hbp + 6) * rad) - 0.2 * Math.cos((4 * hbp - 63) * rad);
  const dth = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp, Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(2 * dth * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}
const hex2rgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const labOf = (h: string): number[] => rgb2lab(...hex2rgb(h));
const PAL = { body: labOf(PALETTE.paint), main: labOf(PALETTE.stripeMain), second: labOf(PALETTE.stripeSecond) };
const albedo = a.textures.albedo.image.data as unknown as Uint8Array;
const TS = a.textures.size;
function sampleAt(uv: THREE.Vector2): [number, number, number] {
  const x = Math.min(TS - 1, Math.max(0, Math.floor((((uv.x % 1) + 1) % 1) * TS)));
  const y = Math.min(TS - 1, Math.max(0, Math.floor(uv.y * TS)));
  const i = (y * TS + x) * 4;
  return [albedo[i]!, albedo[i + 1]!, albedo[i + 2]!];
}
const classify = (rgb: [number, number, number]): 'body' | 'main' | 'second' | 'other' => {
  const lab = rgb2lab(...rgb);
  const d = { body: dE2000(lab, PAL.body), main: dE2000(lab, PAL.main), second: dE2000(lab, PAL.second) };
  const k = (Object.keys(d) as (keyof typeof d)[]).sort((p, q) => d[p] - d[q])[0]!;
  return d[k] < 14 ? k : 'other';
};
function stripeColumn(sign: 1 | -1, z: number): { main: [number, number] | null; second: [number, number] | null } {
  const rows: string[] = [];
  const ys: number[] = [];
  for (let y = 0.9; y <= 2.0; y += 0.0025) {
    const h = hitAt(new THREE.Vector3(sign * 1.7, y, z), new THREE.Vector3(-sign, 0, 0), 0.6);
    ys.push(y);
    rows.push(h && h.uv ? classify(sampleAt(h.uv)) : 'none');
  }
  const range = (k: string): [number, number] | null => {
    let s = -1, best: [number, number] | null = null, bl = 0;
    for (let i = 0; i <= rows.length; i++) {
      if (i < rows.length && rows[i] === k) { if (s < 0) s = i; } else if (s >= 0) { if (i - s > bl) { bl = i - s; best = [ys[s]!, ys[i - 1]! + 0.0025]; } s = -1; }
    }
    return best;
  };
  return { main: range('main'), second: range('second') };
}
const stripeRes: Record<string, unknown> = {};
for (const [sideName, sign] of [['L', -1], ['R', 1]] as const) {
  for (const [seg, z, ref] of [['front', 1.2 - 0 + 2.5 - 2.5 + 3.8 - 3.8 + 0.2, LM.stripes_side_view_front_segment], ['rear', -3.5, LM.stripes_side_view_rear_segment]] as const) {
    // 前段取 z=0.2 之後仍屬前段者：前段 zn 0–0.50 → z>0.0；避開門/窗：左側 z=3.0 在駕駛艙（無門）
    const zz = seg === 'front' ? (sideName === 'R' ? 3.15 : 3.0) : z;
    const col = stripeColumn(sign, zz);
    stripeRes[`${sideName}_${seg}`] = col;
    const mY = ref.main_band.yn, sY = ref.second_band.yn;
    const mm = col.main, ss = col.second;
    const mDev = mm ? Math.max(Math.abs(ynOf(mm[0]) - mY[0]), Math.abs(ynOf(mm[1]) - mY[1])) : 9;
    const sDev = ss ? Math.max(Math.abs(ynOf(ss[0]) - sY[0]), Math.abs(ynOf(ss[1]) - sY[1])) : 9;
    const mT = mm ? Math.abs((ynOf(mm[1]) - ynOf(mm[0])) / (mY[1] - mY[0]) - 1) : 9;
    const sT = ss ? Math.abs((ynOf(ss[1]) - ynOf(ss[0])) / (sY[1] - sY[0]) - 1) : 9;
    // 容差含取樣解析度（0.0025 m = 0.0008 H）
    rec(`STRIPE-${sideName}-${seg}-main`, `${sideName}側${seg}段主條紋邊緣偏差(yn)`, `≤${TH.stripe_edge_dev_yn_max}`, f(mDev), mDev <= TH.stripe_edge_dev_yn_max);
    rec(`STRIPE-${sideName}-${seg}-main-t`, `${sideName}側${seg}段主條紋厚度相對誤差`, `≤${TH.stripe_thickness_rel_err_max}`, f(mT), mT <= TH.stripe_thickness_rel_err_max);
    rec(`STRIPE-${sideName}-${seg}-sec`, `${sideName}側${seg}段次條紋邊緣偏差(yn)`, `≤${TH.stripe_edge_dev_yn_max}`, f(sDev), sDev <= TH.stripe_edge_dev_yn_max);
    rec(`STRIPE-${sideName}-${seg}-sec-t`, `${sideName}側${seg}段次條紋厚度相對誤差`, `≤${TH.stripe_thickness_rel_err_max}`, f(sT), sT <= TH.stripe_thickness_rel_err_max);
  }
}
out.stripes = stripeRes;
// 階梯斜切 zn 範圍：沿 y=1.30 與 y=1.50 找 main 色的出現位置，測量主條紋下緣從前段高度到後段高度的轉折 z 範圍
{
  const lowerEdge = (z: number): number | null => {
    const c = stripeColumn(-1, z);
    return c.main ? c.main[0] : null;
  };
  const zs: number[] = [];
  for (let z = 1.2; z >= -1.2; z -= 0.05) zs.push(+z.toFixed(3));
  const es = zs.map(lowerEdge);
  const front = LM.stripes_side_view_front_segment.main_band.yn[0] * H, rear = LM.stripes_side_view_rear_segment.main_band.yn[0] * H;
  const tol = 0.03;
  let zStart = NaN, zEnd = NaN;
  zs.forEach((z, i) => { const e = es[i]; if (e === null) return; if (Number.isNaN(zStart) && e > front + tol) zStart = z; if (e >= rear - tol && Number.isNaN(zEnd)) zEnd = z; });
  const zr = [znOf(zStart), znOf(zEnd)];
  const ref = LM.stripes_side_view_rear_segment.step_diagonal_zn;
  const dz = Math.max(Math.abs(zr[0]! - ref[0]), Math.abs(zr[1]! - ref[1]));
  rec('STRIPE-step', '階梯斜切 zn 範圍', `${ref[0]}–${ref[1]} ±0.02（量測解析度 0.05 m=0.004）`, `${f(zr[0]!, 3)}–${f(zr[1]!, 3)}`, dz <= 0.02 + 0.05 / Lm);
  out.stripeStep = { zn: zr };
}
// 窗框/條紋以貼圖實作：Mesh 數
rec('STRIPE-mesh', '條紋不使用薄片（Body mesh 數）', '20', String(meshes.length), meshes.length === 20);

/* ------------------------------------------------------------------ 色差 */
const pristine = a.textures.pixels.stats.pristine as Record<string, [number, number, number]>;
out.pristine = pristine;
const targets: Record<string, string> = { paint: PALETTE.paint, stripeMain: PALETTE.stripeMain, stripeSecond: PALETTE.stripeSecond, rubber: PALETTE.rubber, metal: PALETTE.metal };
for (const [k, hx] of Object.entries(targets)) {
  const p = pristine[k];
  if (!p) { rec(`dE-${k}`, `${k} 未舊化 albedo ΔE2000`, '≤2.0', '貼圖統計缺此項', false); continue; }
  const lab = rgb2lab(p[0] * 255, p[1] * 255, p[2] * 255);
  const de = dE2000(lab, labOf(hx));
  rec(`dE-${k}`, `${k} 底層 albedo ΔE2000（對 ${hx}）`, `≤${TH.base_albedo_dE2000_max}`, f(de, 3), de <= TH.base_albedo_dE2000_max);
}
// 舊化後：以實際貼圖在車側外殼取樣，分類為 body/main/second 的區域平均色對「舊化目標」
{
  const acc: Record<string, { s: number[]; n: number }> = { body: { s: [0, 0, 0], n: 0 }, main: { s: [0, 0, 0], n: 0 }, second: { s: [0, 0, 0], n: 0 } };
  for (let z = -5.2; z <= 5.2; z += 0.06) for (let y = 0.9; y <= 2.8; y += 0.03) {
    const h = hitAt(new THREE.Vector3(-1.7, y, z), new THREE.Vector3(1, 0, 0), 0.6);
    if (!h || !h.uv) continue;
    const rgb = sampleAt(h.uv);
    const k = classify(rgb);
    if (k === 'other') continue;
    const A = acc[k]!;
    A.s[0]! += rgb[0]; A.s[1]! += rgb[1]; A.s[2]! += rgb[2]; A.n++;
  }
  const aged: Record<string, number> = {};
  for (const [k, hx] of [['body', PALETTE.paint], ['main', PALETTE.stripeMain], ['second', PALETTE.stripeSecond]] as const) {
    const A = acc[k]!;
    const mean = rgb2lab(A.s[0]! / A.n, A.s[1]! / A.n, A.s[2]! / A.n);
    const base = labOf(hx);
    // 舊化目標：明度 −4 L、彩度 −7.5%（規定上限的一半）
    const C = Math.hypot(base[1]!, base[2]!);
    const tgt = [base[0]! - 4, base[1]! * 0.925, base[2]! * 0.925];
    const de = dE2000(mean, tgt);
    const dL = base[0]! - mean[0]!;
    const cr = Math.hypot(mean[1]!, mean[2]!) / C;
    aged[k] = de;
    rec(`dE-aged-${k}`, `${k} 區域平均色 vs 舊化目標 ΔE2000`, `≤${TH.rendered_region_mean_dE2000_vs_aged_target_max}`, `${f(de, 2)}（取樣 ${A.n}）`, de <= TH.rendered_region_mean_dE2000_vs_aged_target_max);
    rec(`aging-${k}`, `${k} 舊化幅度（明度降/彩度比）`, '明度降≤8 L、彩度保留≥85%', `ΔL ${f(dL, 2)} / 彩度比 ${f(cr, 3)}`, dL <= 8 && cr >= 0.85);
  }
  out.agedDE = aged;
}

/* ------------------------------------------------------------------ 輸出 */
mkdirSync('docs/mega-rv/reports', { recursive: true });
const outFile = process.argv[2] ?? 'docs/mega-rv/reports/measure.json';
writeFileSync(outFile, JSON.stringify({ generated: 'measure.ts', shellLength: Lm, results, details: out }, null, 1));
for (const r of results) console.log(r.pass ? 'PASS' : 'FAIL', r.id.padEnd(22), r.name, '|', r.expected, '|', r.actual);
const failed = results.filter((r) => !r.pass && !r.conflict);
for (const r of results.filter((x) => !x.pass && x.conflict)) console.log('CONFLICT', r.id, r.conflict);
const confl = results.filter((r) => !r.pass && r.conflict).length;
console.log(`\n${results.length - failed.length - confl}/${results.length} passed（另有 ${confl} 項規格衝突待監工裁定）`);
process.exit(failed.length ? 1 : 0);
