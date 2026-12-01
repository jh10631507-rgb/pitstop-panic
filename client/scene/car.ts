/**
 * Kuroda Bitz 3D 模型：每個可損壞零件都是獨立節點（規格第 05 節），整台車一次 draw call。
 * 尺寸全部來自 shared/carLayout.ts，與物理、走動區域一致。
 */
import { MeshBuilder } from '../render/mesh.ts';
import type { MeshData } from '../render/mesh.ts';
import { CAR, WHEEL, WHEELS, DRIVER_SEAT } from '../../shared/carLayout.ts';
import { wheelCenterY, maxSteerAngle } from '../../shared/vehicle.ts';
import { m4fromTRS, m4mul } from '../render/mat4.ts';

export const CAR_NODE_NAMES = [
  'root', 'shell', 'door_fl', 'door_fr', 'door_rl', 'door_rr', 'hood', 'trunk_lid', 'roof', 'roof_rack',
  'windshield_front', 'windshield_rear', 'headlight_l', 'headlight_r', 'taillight_l', 'taillight_r',
  'dashboard', 'steering_wheel', 'driver_seat', 'rear_bench', 'engine', 'battery', 'nitro', 'exhaust', 'toolbox', 'ladder',
  'chassis', 'hub_fl', 'hub_fr', 'hub_rl', 'hub_rr', 'tire_fl', 'tire_fr', 'tire_rl', 'tire_rr',
  'rim_fl', 'rim_fr', 'rim_rl', 'rim_rr', 'suspension_fl', 'suspension_fr', 'suspension_rl', 'suspension_rr',
  'window_l', 'window_r', 'cabin_floor',
] as const;
export type CarNode = typeof CAR_NODE_NAMES[number];
export const CN: Record<CarNode, number> = Object.fromEntries(CAR_NODE_NAMES.map((n, i) => [n, i])) as Record<CarNode, number>;

let PAINT = '#2e6fe0';
let PAINT_DARK = '#1d4fb0';
const CREAM = '#f2efe6';
const TRIM = '#26282d';
const INTERIOR = '#3a3d42';
const MAT = '#2e3135';
const HAZARD = '#ffc72c';
const SEAT = '#e0592f';
const METAL = '#c9ced6';
const TIRE = '#1f2023';

/** 方向盤柱的傾角（從垂直往駕駛方向倒） */
export const COLUMN_TILT = 0.95;
const HATCH_OPEN = 1.25;

export interface CarMeshes {
  body: MeshData;
  glass: MeshData;
}

function wheelGeometry(b: MeshBuilder, i: number): void {
  const side = WHEELS[i].x < 0 ? -1 : 1;
  // 輪胎：圓柱軸沿 X
  b.node = CN.tire_fl + i;
  b.setColor(TIRE);
  b.push().rotateZ(Math.PI / 2).translate(0, -WHEEL.width / 2, 0);
  b.cylinder(WHEEL.radius, WHEEL.radius, WHEEL.width, 18, { smooth: true });
  b.pop();
  // 胎紋凸塊
  for (let k = 0; k < 14; k++) {
    b.push().rotateX((k / 14) * Math.PI * 2).box(WHEEL.width * 0.9, 0.025, 0.09, 0, WHEEL.radius + 0.004, 0).pop();
  }
  // 輪框（朝車外的一面）：rotateZ(-side·90°) 讓圓柱軸指向車外
  b.node = CN.rim_fl + i;
  b.setColor(METAL);
  b.push().rotateZ(-side * Math.PI / 2).translate(0, WHEEL.width / 2 - 0.02, 0);
  b.cylinder(0.27, 0.24, 0.05, 14, { smooth: false });
  b.setColor('#8c939b');
  b.push().translate(0, 0.05, 0).cylinder(0.07, 0.05, 0.04, 8, { smooth: false }).pop();
  b.pop();
  b.setColor(METAL);
  for (let k = 0; k < 5; k++) {
    b.push().rotateX((k / 5) * Math.PI * 2).box(0.04, 0.2, 0.06, side * (WHEEL.width / 2 + 0.02), 0.12, 0).pop();
  }
}

export function buildCarMeshes(paint?: { color: string; dark: string }): CarMeshes {
  PAINT = paint?.color ?? '#2e6fe0';
  PAINT_DARK = paint?.dark ?? '#1d4fb0';
  const b = new MeshBuilder();
  const g = new MeshBuilder();
  const hw = CAR.halfWidth;
  const belt = 1.55;

  // ── 底盤 ──
  b.node = CN.chassis;
  b.setColor('#1b1c1f');
  b.boxMinMax(-0.92, 0.22, -2.35, 0.92, 0.3, 2.3);

  // ── 車廂地板、斜階、後車廂貨台 ──
  b.node = CN.cabin_floor;
  b.setColor(MAT);
  b.boxMinMax(-0.95, 0.3, -1.2, 0.95, CAR.floorY, CAR.cabinStepZ0);
  // 斜階
  const z0 = CAR.cabinStepZ0, z1 = CAR.cabinStepZ1, y0 = CAR.floorY, y1 = CAR.trunkFloorY;
  b.setColor('#3b3f45');
  b.quad([-0.95, y0, z0], [0.95, y0, z0], [0.95, y1, z1], [-0.95, y1, z1]);
  b.tri([0.95, y0, z0], [0.95, 0.3, z1], [0.95, y1, z1]);
  b.tri([-0.95, y0, z0], [-0.95, y1, z1], [-0.95, 0.3, z1]);
  // 斜階上下緣的警示黃條（高度變化提示）
  b.setColor(HAZARD);
  b.boxMinMax(-0.9, y0, z0 - 0.02, 0.9, y0 + 0.015, z0 + 0.06);
  b.boxMinMax(-0.9, y1 - 0.005, z1 - 0.06, 0.9, y1 + 0.015, z1 + 0.02);
  // 貨台（花紋鋼板）
  b.setColor('#8c939b');
  b.boxMinMax(-0.95, 0.3, z1, 0.95, y1, CAR.trunkRearZ + 0.02);
  b.setColor('#a3aab2');
  for (let x = -0.8; x <= 0.81; x += 0.2) {
    for (let z = z1 + 0.1; z < CAR.trunkRearZ; z += 0.2) b.box(0.08, 0.012, 0.03, x, y1 + 0.006, z);
  }

  // ── 車殼 ──
  b.node = CN.shell;
  b.setColor(PAINT);
  // 前臉
  b.boxMinMax(-hw, 0.5, CAR.frontZ, hw, CAR.hoodY - 0.02, CAR.frontZ + 0.08);
  // 引擎室側壁（前葉子板）
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -hw : hw - 0.06, x1 = s < 0 ? -hw + 0.06 : hw;
    b.boxMinMax(x0, 0.5, CAR.frontZ, x1, CAR.hoodY - 0.02, -1.98);
    b.boxMinMax(x0, 0.95, -1.98, x1, CAR.hoodY - 0.02, -1.1);
    // 車門後方到後輪前
    // 後輪拱上方與後葉子板
    b.boxMinMax(x0, 0.95, 1.12, x1, belt, 1.98);
    b.boxMinMax(x0, 0.3, 1.98, x1, belt, CAR.rearZ);
  }
  // 下方裙邊（黑）
  b.setColor(TRIM);
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? -hw - 0.02 : hw - 0.05, x1 = s < 0 ? -hw + 0.05 : hw + 0.02;
    b.boxMinMax(x0, 0.26, -1.12, x1, 0.4, 1.12);
  }
  // 輪拱飾條
  for (const w of WHEELS) {
    const s = w.x < 0 ? -1 : 1;
    for (let k = 0; k <= 8; k++) {
      const a = (k / 8) * Math.PI;
      const cz = w.z + Math.cos(a) * 0.5, cy = WHEEL.radius + Math.sin(a) * 0.5;
      b.push().translate(s * (hw + 0.005), cy, cz).rotateX(-a).box(0.08, 0.06, 0.2).pop();
    }
  }
  // 前後保險桿
  b.boxMinMax(-hw - 0.02, 0.25, CAR.frontZ - 0.1, hw + 0.02, 0.55, CAR.frontZ + 0.05);
  b.boxMinMax(-hw - 0.02, 0.25, CAR.rearZ - 0.05, hw + 0.02, 0.55, CAR.rearZ + 0.1);
  // 水箱罩
  b.setColor('#17181b');
  b.boxMinMax(-0.4, 0.6, CAR.frontZ - 0.01, 0.4, 0.95, CAR.frontZ + 0.02);
  b.setColor('#4a4f57');
  for (let y = 0.65; y < 0.95; y += 0.07) b.boxMinMax(-0.38, y, CAR.frontZ - 0.02, 0.38, y + 0.025, CAR.frontZ);
  // 後擋泥牆（後車廂後緣，貨物不會掉出去）
  b.setColor(PAINT_DARK);
  b.boxMinMax(-hw, 0.3, CAR.trunkRearZ + 0.02, hw, CAR.trunkFloorY + 0.3, CAR.rearZ);
  // 車牌位置（空白，沒有真實車牌樣式）
  b.setColor(CREAM);
  b.boxMinMax(-0.25, 0.6, CAR.rearZ - 0.005, 0.25, 0.78, CAR.rearZ + 0.012);

  // A 柱、B 柱、C 柱、車頂邊框
  b.setColor(TRIM);
  for (const s of [-1, 1]) {
    const x = s * (hw - 0.04);
    // A 柱（沿擋風玻璃斜邊）
    const ax0 = CAR.windshieldBottomZ, ay0 = CAR.hoodY, ax1 = CAR.windshieldTopZ, ay1 = CAR.roofY - 0.06;
    const len = Math.hypot(ax1 - ax0, ay1 - ay0);
    const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
    // rotateX(-atan2(dy, dz)) 讓盒子的 +Z 軸對齊 (dz, dy) 方向
    b.push().translate(x, (ay0 + ay1) / 2, (ax0 + ax1) / 2).rotateX(-ang).box(0.08, 0.08, len).pop();
    // B 柱、C 柱
    b.boxMinMax(x - 0.04, belt, 0.06, x + 0.04, CAR.roofY - 0.05, 0.16);
    b.boxMinMax(x - 0.04, belt, CAR.roofRearZ - 0.1, x + 0.04, CAR.roofY - 0.05, CAR.roofRearZ);
    // 腰線飾條
    b.boxMinMax(x - 0.045, belt - 0.03, -1.12, x + 0.045, belt + 0.02, CAR.roofRearZ);
  }
  // 後照鏡與遮陽板（車內視覺錨點）
  b.setColor('#1d1e21');
  b.boxMinMax(-0.03, CAR.roofInnerY - 0.12, CAR.windshieldTopZ - 0.08, 0.03, CAR.roofInnerY, CAR.windshieldTopZ - 0.03);
  b.boxMinMax(-0.17, CAR.roofInnerY - 0.2, CAR.windshieldTopZ - 0.13, 0.17, CAR.roofInnerY - 0.11, CAR.windshieldTopZ - 0.08);
  b.setColor('#9ec4e0');
  // 鏡面朝向車內（+Z）
  b.boxMinMax(-0.15, CAR.roofInnerY - 0.19, CAR.windshieldTopZ - 0.08, 0.15, CAR.roofInnerY - 0.12, CAR.windshieldTopZ - 0.074);
  b.setColor('#cfc8b6');
  for (const s of [-1, 1]) b.boxMinMax(s * 0.08, CAR.roofInnerY - 0.03, CAR.windshieldTopZ - 0.02, s * 0.62, CAR.roofInnerY, CAR.windshieldTopZ + 0.28);
  // 擋風玻璃下緣
  b.boxMinMax(-hw + 0.04, CAR.hoodY - 0.02, CAR.windshieldBottomZ - 0.05, hw - 0.04, CAR.hoodY + 0.05, CAR.windshieldBottomZ + 0.05);

  // ── 車門（四扇，獨立節點；鉸鏈在前緣） ──
  const doors: [number, number, number, number][] = [
    [CN.door_fl, -1, -1.1, 0.06], [CN.door_fr, 1, -1.1, 0.06], [CN.door_rl, -1, 0.16, 1.12], [CN.door_rr, 1, 0.16, 1.12],
  ];
  for (const [node, s, za, zb] of doors) {
    b.node = node;
    b.setColor(PAINT);
    const x0 = s < 0 ? -hw : hw - 0.06, x1 = s < 0 ? -hw + 0.06 : hw;
    b.boxMinMax(x0, 0.4, za + 0.01, x1, belt - 0.03, zb - 0.01);
    // 門內飾板
    b.setColor(INTERIOR);
    b.boxMinMax(s < 0 ? -hw + 0.06 : hw - 0.08, 0.5, za + 0.05, s < 0 ? -hw + 0.08 : hw - 0.06, belt - 0.08, zb - 0.05);
    // 門把（Phase 2 抓握點）
    b.setColor('#d8dce2');
    b.boxMinMax(s < 0 ? -hw - 0.04 : hw, 1.28, zb - 0.32, s < 0 ? -hw : hw + 0.04, 1.34, zb - 0.12);
  }

  // ── 引擎蓋（鉸鏈在後緣） ──
  b.node = CN.hood;
  b.setColor(PAINT);
  b.boxMinMax(-hw + 0.01, CAR.hoodY - 0.06, CAR.hoodFrontZ - 0.09, hw - 0.01, CAR.hoodY, CAR.windshieldBottomZ - 0.04);
  b.setColor(CREAM);
  b.boxMinMax(-0.12, CAR.hoodY, CAR.hoodFrontZ - 0.05, 0.12, CAR.hoodY + 0.006, CAR.windshieldBottomZ - 0.1);

  // ── 車頂與行李架 ──
  b.node = CN.roof;
  b.setColor(CREAM);
  b.boxMinMax(-hw, CAR.roofInnerY, CAR.windshieldTopZ - 0.06, hw, CAR.roofY, CAR.roofRearZ + 0.04);
  // 止滑條（標示可行走路線）
  b.setColor('#3d4046');
  for (let z = -0.2; z < CAR.roofRearZ - 0.1; z += 0.32) b.boxMinMax(-0.7, CAR.roofY, z, 0.7, CAR.roofY + 0.008, z + 0.12);
  b.node = CN.roof_rack;
  b.setColor('#2a2c31');
  for (const s of [-1, 1]) {
    b.boxMinMax(s * 0.86 - 0.035, CAR.roofY + 0.12, -0.2, s * 0.86 + 0.035, CAR.roofY + 0.17, CAR.roofRearZ - 0.08);
    for (const z of [-0.15, 0.55, CAR.roofRearZ - 0.15]) b.box(0.05, 0.13, 0.05, s * 0.86, CAR.roofY + 0.065, z);
  }

  // ── 尾門（打開狀態，鉸鏈在車頂後緣） ──
  b.node = CN.trunk_lid;
  b.setColor(PAINT);
  b.push().translate(0, CAR.roofY, CAR.roofRearZ).rotateX(HATCH_OPEN);
  // 尾門往後下方延伸（關閉時），旋轉後指向後上方
  b.boxMinMax(-hw + 0.02, -0.04, 0, hw - 0.02, 0.02, 0.12);
  b.boxMinMax(-hw + 0.02, -0.04, 0.12, -hw + 0.12, 0.02, 1.0);
  b.boxMinMax(hw - 0.12, -0.04, 0.12, hw - 0.02, 0.02, 1.0);
  b.boxMinMax(-hw + 0.02, -0.04, 0.7, hw - 0.02, 0.02, 1.0);
  b.pop();

  // ── 燈 ──
  for (const [node, s] of [[CN.headlight_l, -1], [CN.headlight_r, 1]] as const) {
    b.node = node;
    b.setColor('#3a3d42');
    b.push().translate(s * 0.66, 0.9, CAR.frontZ).rotateX(Math.PI / 2).cylinder(0.19, 0.19, 0.05, 16, { smooth: false }).pop();
    b.setColor('#fff4d6', 255);
    b.push().translate(s * 0.66, 0.9, CAR.frontZ - 0.01).rotateX(Math.PI / 2).cylinder(0.15, 0.12, 0.04, 16, { smooth: false }).pop();
  }
  for (const [node, s] of [[CN.taillight_l, -1], [CN.taillight_r, 1]] as const) {
    b.node = node;
    b.setColor('#ff3b30', 210);
    b.boxMinMax(s < 0 ? -hw - 0.01 : hw - 0.14, 0.95, CAR.rearZ - 0.01, s < 0 ? -hw + 0.14 : hw + 0.01, 1.45, CAR.rearZ + 0.02);
  }

  // ── 儀表板、方向盤、座椅 ──
  b.node = CN.dashboard;
  b.setColor(INTERIOR);
  b.boxMinMax(-0.95, CAR.floorY, -1.25, 0.95, 1.05, -0.92);
  b.push().translate(0, 1.05, -1.0).rotateX(-0.35).boxMinMax(-0.95, 0, -0.25, 0.95, 0.2, 0.12).pop();
  // 儀表（速度、HP、熱度）
  b.setColor('#16181b');
  b.push().translate(DRIVER_SEAT.wheelX, 1.25, -0.94).rotateX(-0.35).box(0.62, 0.2, 0.02).pop();
  b.setColor('#5ef0c8', 220);
  for (const dx of [-0.18, 0, 0.18]) {
    b.push().translate(DRIVER_SEAT.wheelX + dx, 1.25, -0.955).rotateX(-0.35 + Math.PI / 2).cylinder(0.065, 0.065, 0.01, 12, { smooth: false }).pop();
  }
  b.node = CN.steering_wheel;
  b.setColor('#1d1e21');
  b.torus(0.2, 0.025, 18, 6);
  b.box(0.36, 0.025, 0.04);
  b.box(0.04, 0.025, 0.18, 0, 0, 0.09);
  b.setColor(HAZARD);
  b.box(0.04, 0.03, 0.05, 0, 0, -0.2);
  b.setColor('#2a2c31');
  b.push().translate(0, -0.22, 0).cylinder(0.03, 0.03, 0.22, 6, { smooth: false }).pop();

  b.node = CN.driver_seat;
  b.setColor(SEAT);
  const sx = DRIVER_SEAT.x;
  b.boxMinMax(sx - 0.27, CAR.floorY, -0.28, sx + 0.27, 0.86, 0.22);
  b.push().translate(sx, 0.86, 0.22).rotateX(0.18).boxMinMax(-0.27, 0, -0.1, 0.27, 0.78, 0.04).pop();
  b.setColor('#c24a24');
  b.push().translate(sx, 1.62, 0.34).rotateX(0.18).box(0.34, 0.2, 0.12).pop();
  b.setColor('#f1f1ee');
  b.boxMinMax(sx - 0.05, 0.861, -0.26, sx + 0.05, 0.866, 0.2);

  b.node = CN.rear_bench;
  b.setColor('#c24a24');
  b.boxMinMax(-0.9, CAR.floorY, 0.72, 0.9, CAR.floorY + 0.03, 1.02);

  // ── 引擎室（引擎蓋下方） ──
  b.node = CN.engine;
  b.setColor('#6b7178');
  b.boxMinMax(-0.5, 0.5, -2.15, 0.45, 1.0, -1.5);
  b.setColor('#e0592f');
  b.boxMinMax(-0.4, 1.0, -2.05, 0.3, 1.08, -1.6);
  b.node = CN.battery;
  b.setColor('#2a2d31');
  b.boxMinMax(0.55, 0.6, -2.1, 0.9, 0.9, -1.75);
  b.setColor('#e5372b');
  b.box(0.06, 0.05, 0.06, 0.62, 0.92, -2.0);
  b.setColor('#1b1c1f');
  b.box(0.06, 0.05, 0.06, 0.82, 0.92, -2.0);

  // ── 後車廂：工具箱、氮氣、梯子 ──
  b.node = CN.toolbox;
  b.setColor('#d93b2f');
  b.boxMinMax(0.38, CAR.trunkFloorY, 1.95, 0.9, CAR.trunkFloorY + 0.32, 2.26);
  b.setColor('#2a2c31');
  b.boxMinMax(0.54, CAR.trunkFloorY + 0.32, 2.08, 0.74, CAR.trunkFloorY + 0.36, 2.13);
  b.node = CN.nitro;
  b.setColor('#2ec5ff');
  b.push().translate(0.72, CAR.trunkFloorY, 1.7).cylinder(0.13, 0.13, 0.55, 12, { smooth: true }).pop();
  b.setColor('#ffffff');
  b.push().translate(0.72, CAR.trunkFloorY + 0.18, 1.7).cylinder(0.135, 0.135, 0.06, 12, { smooth: true }).pop();
  b.setColor('#9aa1a9');
  b.push().translate(0.72, CAR.trunkFloorY + 0.55, 1.7).cylinder(0.05, 0.04, 0.08, 8, { smooth: false }).pop();
  b.node = CN.ladder;
  b.setColor(HAZARD);
  {
    const ax = CAR.ladderX0 + 0.06, bx = CAR.ladderX1 - 0.04;
    const zb = CAR.ladderBottomZ + 0.08, yb = CAR.trunkFloorY;
    const zt = CAR.roofRearZ - 0.02, yt = CAR.roofY + 0.05;
    const len = Math.hypot(zt - zb, yt - yb);
    const ang = Math.atan2(yt - yb, zt - zb);
    for (const x of [ax, bx]) b.push().translate(x, (yb + yt) / 2, (zb + zt) / 2).rotateX(-ang).box(0.05, 0.05, len).pop();
    for (let t = 0.12; t < 1; t += 0.16) {
      b.box(bx - ax, 0.035, 0.05, (ax + bx) / 2, yb + (yt - yb) * t, zb + (zt - zb) * t);
    }
  }

  // ── 排氣管 ──
  b.node = CN.exhaust;
  b.setColor('#8c939b');
  b.push().translate(0.55, 0.32, CAR.rearZ - 0.1).rotateX(Math.PI / 2).cylinder(0.06, 0.06, 0.25, 8, { smooth: false }).pop();

  // ── 車輪、懸吊 ──
  for (let i = 0; i < 4; i++) {
    wheelGeometry(b, i);
    b.node = CN.suspension_fl + i;
    b.setColor('#e0592f');
    // 彈簧以單位高度建立，執行時沿 Y 縮放
    for (let k = 0; k < 5; k++) b.push().translate(0, k * 0.2 + 0.1, 0).torus(0.07, 0.014, 8, 4).pop();
    b.setColor('#3a3d42');
    b.cylinder(0.03, 0.03, 1, 6, { smooth: false });
  }

  // ── 玻璃（半透明，另一個網格，共用節點） ──
  g.node = CN.windshield_front;
  g.setColor('#bfe3ff');
  g.quad([-hw + 0.06, CAR.hoodY + 0.03, CAR.windshieldBottomZ], [hw - 0.06, CAR.hoodY + 0.03, CAR.windshieldBottomZ], [hw - 0.06, CAR.roofInnerY, CAR.windshieldTopZ], [-hw + 0.06, CAR.roofInnerY, CAR.windshieldTopZ]);
  for (const [node, s] of [[CN.window_l, -1], [CN.window_r, 1]] as const) {
    g.node = node;
    const x = s * (hw - 0.03);
    // 前三角窗（沿 A 柱）
    const zA = CAR.windshieldBottomZ + (CAR.windshieldTopZ - CAR.windshieldBottomZ) * ((belt - CAR.hoodY) / (CAR.roofY - CAR.hoodY));
    g.tri([x, belt, zA], [x, belt, -0.35], [x, CAR.roofInnerY, CAR.windshieldTopZ]);
    g.quad([x, belt, -0.35], [x, belt, CAR.roofRearZ - 0.1], [x, CAR.roofInnerY, CAR.roofRearZ - 0.1], [x, CAR.roofInnerY, -0.35]);
  }
  g.node = CN.windshield_rear;
  g.push().translate(0, CAR.roofY, CAR.roofRearZ).rotateX(HATCH_OPEN);
  g.quad([-hw + 0.12, -0.01, 0.12], [hw - 0.12, -0.01, 0.12], [hw - 0.12, -0.01, 0.7], [-hw + 0.12, -0.01, 0.7]);
  g.pop();

  return { body: b.build(), glass: g.build() };
}

/** 車輛動態節點：車輪位置與轉向、輪胎轉動、方向盤、懸吊伸縮 */
export interface CarPose {
  comp: number[];
  spin: number[];
  steer: number;
  speed: number;
  /** 0..1，Phase 2 起依損壞狀態顯示 */
  hoodOpen: number;
}

const local = new Float64Array(16);
const tmpM = new Float64Array(16);

/** 把節點本地矩陣寫進 nodes（模型空間，column-major，每個 16 floats） */
export function poseCar(out: Float32Array, pose: CarPose): void {
  // 靜態節點：單位矩陣
  for (let n = 0; n < CAR_NODE_NAMES.length; n++) {
    const o = n * 16;
    out.fill(0, o, o + 16);
    out[o] = out[o + 5] = out[o + 10] = out[o + 15] = 1;
  }
  const steerAngle = -pose.steer * maxSteerAngle(pose.speed);
  for (let i = 0; i < 4; i++) {
    const w = WHEELS[i];
    const wy = wheelCenterY(pose.comp[i]);
    const yaw = w.front ? steerAngle : 0;
    // 輪轂
    m4fromTRS(local, w.x, wy, w.z, 0, yaw, 0);
    writeNode(out, CN.hub_fl + i, local);
    // 輪胎與輪框：輪轂 × 繞 X 旋轉（前進時頂部往前 → 負角度）
    m4fromTRS(tmpM, 0, 0, 0, -pose.spin[i], 0, 0);
    m4mul(local, local, tmpM);
    writeNode(out, CN.tire_fl + i, local);
    writeNode(out, CN.rim_fl + i, local);
    // 懸吊：從輪心延伸到掛點
    const h = WHEEL.mountY - wy;
    m4fromTRS(local, w.x * 0.82, wy, w.z, 0, 0, 0, 1, Math.max(0.05, h), 1);
    writeNode(out, CN.suspension_fl + i, local);
  }
  // 方向盤：沿轉向柱旋轉
  m4fromTRS(local, DRIVER_SEAT.wheelX, DRIVER_SEAT.wheelY, DRIVER_SEAT.wheelZ, COLUMN_TILT, 0, 0);
  m4fromTRS(tmpM, 0, 0, 0, 0, -pose.steer * 2.4, 0);
  m4mul(local, local, tmpM);
  writeNode(out, CN.steering_wheel, local);
  // 引擎蓋開合（鉸鏈在後緣）
  if (pose.hoodOpen > 0) {
    m4fromTRS(local, 0, CAR.hoodY, CAR.windshieldBottomZ, -pose.hoodOpen * 1.2, 0, 0);
    m4fromTRS(tmpM, 0, -CAR.hoodY, -CAR.windshieldBottomZ, 0, 0, 0);
    m4mul(local, local, tmpM);
    writeNode(out, CN.hood, local);
  }
}

function writeNode(out: Float32Array, node: number, m: Float64Array): void {
  const o = node * 16;
  for (let i = 0; i < 16; i++) out[o + i] = m[i];
}

export const CAR_NODE_COUNT = CAR_NODE_NAMES.length;
