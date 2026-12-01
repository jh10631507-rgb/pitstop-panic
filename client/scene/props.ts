/**
 * Phase 2 的道具與損壞效果：6 件工具、修補包、安全繩、引擎火焰、擋風玻璃泥巴。
 * 一個網格、多個節點；不顯示的節點寫入零矩陣（三角形退化成點，不會畫出來）。
 */
import { MeshBuilder } from '../render/mesh.ts';
import type { MeshData } from '../render/mesh.ts';
import { m4fromTRS, m4mul } from '../render/mat4.ts';
import { CAR } from '../../shared/carLayout.ts';
import { TOOL_IDS, TOOL_SLOTS, KIT_BOX } from '../../shared/parts.ts';
import type { ToolId } from '../../shared/parts.ts';

/** 節點：1..6 工具、7..8 修補包、9..11 安全繩、12 火焰、13 泥巴 */
export const PN = { tool0: 1, kit0: 7, rope0: 9, fire: 12, mud: 13 } as const;
export const PROP_NODE_COUNT = 14;
export const ROPE_SLOTS = 3;

function buildTool(b: MeshBuilder, id: ToolId): void {
  switch (id) {
    case 'jack': // 千斤頂：紅色底座＋銀色搖桿
      b.setColor('#e0452f');
      b.box(0.16, 0.06, 0.1, 0, -0.03, 0);
      b.box(0.05, 0.08, 0.05, 0, 0.03, 0);
      b.setColor('#c9ccd3');
      b.push().translate(0.04, 0.02, 0).rotateZ(-0.9).translate(0, 0.09, 0).cylinder(0.008, 0.008, 0.18, 6).pop();
      break;
    case 'patch': // 補胎工具：黃色管子＋黑色噴嘴
      b.setColor('#ffcf3a');
      b.push().rotateX(Math.PI / 2).cylinder(0.025, 0.025, 0.13, 10, { smooth: true }).pop();
      b.setColor('#26282d');
      b.push().translate(0, 0, -0.075).rotateX(Math.PI / 2).cylinder(0.008, 0.016, 0.035, 8).pop();
      break;
    case 'wrench': // 扳手：銀色長柄＋開口端
      b.setColor('#c9ccd3');
      b.box(0.03, 0.012, 0.2, 0, 0, 0);
      b.push().translate(0, 0, -0.11).torus(0.03, 0.009, 10, 5).pop();
      b.setColor('#3a8bff');
      b.box(0.034, 0.016, 0.08, 0, 0, 0.06);
      break;
    case 'extinguisher': // 滅火器：紅色瓶身＋黑色噴管
      b.setColor('#e3262d');
      b.push().translate(0, -0.08, 0).cylinder(0.045, 0.045, 0.2, 12, { smooth: true }).pop();
      b.setColor('#26282d');
      b.push().translate(0, 0.04, 0).cylinder(0.02, 0.02, 0.04, 8).pop();
      b.push().translate(0, 0.055, -0.03).rotateX(Math.PI / 2).cylinder(0.008, 0.008, 0.08, 6).pop();
      break;
    case 'wiper': // 刮水器：綠色握把＋寬刮條
      b.setColor('#2fbf8f');
      b.box(0.022, 0.022, 0.16, 0, 0, 0.02);
      b.setColor('#26282d');
      b.box(0.2, 0.03, 0.02, 0, 0, -0.07);
      break;
    case 'gloves': // 絕緣手套：橘色
      b.setColor('#ff8a1f');
      b.push().scale(1, 0.55, 1.3).sphere(0.05, 5, 8).pop();
      b.push().translate(0.07, 0, 0.01).scale(1, 0.55, 1.3).sphere(0.045, 5, 8).pop();
      break;
  }
}

export function buildPropsMesh(): MeshData {
  const b = new MeshBuilder();
  TOOL_IDS.forEach((id, i) => { b.node = PN.tool0 + i; buildTool(b, id); });
  for (let k = 0; k < 2; k++) {
    b.node = PN.kit0 + k;
    b.setColor('#f4f1ea');
    b.box(0.13, 0.08, 0.1, 0, 0.04, 0);
    b.setColor('#2bb24c');
    b.box(0.08, 0.084, 0.022, 0, 0.04, 0);
    b.box(0.022, 0.084, 0.08, 0, 0.04, 0);
  }
  // 安全繩：沿 +Z 長 1 m，由節點矩陣縮放到實際長度
  for (let k = 0; k < ROPE_SLOTS; k++) {
    b.node = PN.rope0 + k;
    b.setColor('#ffd23a');
    b.push().translate(0, 0, 0.5).rotateX(Math.PI / 2).cylinder(0.018, 0.018, 1, 6).pop();
  }
  // 火焰：幾團發光的橘黃色
  b.node = PN.fire;
  for (const [x, z, r, c] of [[0, 0, 0.22, '#ff5a1f'], [-0.18, 0.1, 0.15, '#ff8c1a'], [0.2, -0.08, 0.16, '#ff7a1a'], [0.02, 0.05, 0.12, '#ffd34a']] as const) {
    b.setColor(c, 1);
    b.push().translate(x, r * 0.8, z).scale(1, 1.7, 1).sphere(r, 5, 8).pop();
  }
  // 泥巴：擋風玻璃上一層深褐色（本地 Y = 玻璃法線）
  b.node = PN.mud;
  b.setColor('#5a3b1f');
  b.box(1.5, 0.02, 0.82, 0, 0, 0);
  b.setColor('#6e4a26');
  b.box(0.6, 0.03, 0.3, -0.35, 0.005, 0.12);
  b.box(0.45, 0.03, 0.25, 0.4, 0.005, -0.15);
  return b.build();
}

const local = new Float64Array(16);
const tmp = new Float64Array(16);

function write(out: Float32Array, node: number, m: Float64Array): void {
  const o = node * 16;
  for (let i = 0; i < 16; i++) out[o + i] = m[i];
}

export function hideAll(out: Float32Array): void {
  out.fill(0);
}

export function placeNode(out: Float32Array, node: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): void {
  m4fromTRS(local, x, y, z, rx, ry, rz, s, s, s);
  write(out, node, local);
}

/** 工具放在工具箱上的位置 */
export function placeToolOnRack(out: Float32Array, i: number): void {
  const s = TOOL_SLOTS[i];
  placeNode(out, PN.tool0 + i, s.x, s.y + 0.03, s.z, 0, 0.4, 0, 0.8);
}

export function placeKits(out: Float32Array, kits: number): void {
  for (let k = 0; k < 2; k++) if (k < kits) placeNode(out, PN.kit0 + k, KIT_BOX.x + (k ? 0.08 : -0.08), KIT_BOX.y - 0.1, KIT_BOX.z);
}

/** 安全繩：從 (ax,ay,az) 拉到 (bx,by,bz) */
export function placeRope(out: Float32Array, slot: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const len = Math.hypot(dx, dy, dz) || 0.01;
  const yaw = Math.atan2(dx, dz);
  const pitch = -Math.atan2(dy, Math.hypot(dx, dz));
  m4fromTRS(local, ax, ay, az, 0, yaw, 0);
  m4fromTRS(tmp, 0, 0, 0, pitch, 0, 0, 1, 1, len);
  m4mul(local, local, tmp);
  write(out, PN.rope0 + slot, local);
}

export function placeFire(out: Float32Array, t: number): void {
  const f = 1 + Math.sin(t * 23) * 0.12 + Math.sin(t * 37) * 0.08;
  m4fromTRS(local, -0.05, CAR.hoodY + 0.02, -1.75, 0, t * 0.7, 0, f, f * (1 + Math.sin(t * 17) * 0.15), f);
  write(out, PN.fire, local);
}

export function placeMud(out: Float32Array): void {
  const y0 = CAR.hoodY, z0 = CAR.windshieldBottomZ, y1 = CAR.roofY - 0.06, z1 = CAR.windshieldTopZ;
  const ang = Math.atan2(-(y1 - y0), z1 - z0); // 本地 Y 轉成玻璃法線（朝前上方）
  placeNode(out, PN.mud, 0, (y0 + y1) / 2 + 0.03, (z0 + z1) / 2 - 0.02, ang, 0, 0);
}
