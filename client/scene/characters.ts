/**
 * 原創卡通角色（D-008）：交通錐「錐仔」、機油罐「油罐」、六角螺帽「螺帽」。
 * 共用同一套骨架節點，程序動畫（走路、蹲下、坐下、伸手、眨眼、眼球看上下）。
 */
import { MeshBuilder } from '../render/mesh.ts';
import type { MeshData } from '../render/mesh.ts';
import type { CharacterId } from '../../shared/protocol.ts';
import { m4fromTRS, m4mul } from '../render/mat4.ts';

export const CH = {
  root: 0, hips: 1, body: 2, eyeL: 3, eyeR: 4, pupilL: 5, pupilR: 6, lidL: 7, lidR: 8, mouth: 9,
  armL: 10, armR: 11, handL: 12, handR: 13, legL: 14, legR: 15, footL: 16, footR: 17, extra: 18,
} as const;
export const CHAR_NODE_COUNT = 19;
const PARENT = [-1, 0, 1, 2, 2, 3, 4, 3, 4, 2, 2, 2, 10, 11, 0, 0, 14, 15, 2];

export interface CharacterSpec {
  id: CharacterId;
  color: string;
  accent: string;
  shoe: string;
  hipH: number;
  legLen: number;
  armLen: number;
  /** 相對髖部 */
  eye: { x: number; y: number; z: number; r: number };
  mouth: { y: number; z: number };
  shoulder: { x: number; y: number; z: number };
  /** 頭頂高度（名牌位置），相對腳底 */
  height: number;
}

export const CHARACTER_SPECS: Record<CharacterId, CharacterSpec> = {
  cone: {
    id: 'cone', color: '#ff7b1c', accent: '#ffffff', shoe: '#2a2c31',
    hipH: 0.5, legLen: 0.42, armLen: 0.46,
    eye: { x: 0.088, y: 0.9, z: -0.17, r: 0.1 },
    mouth: { y: 0.66, z: -0.215 },
    shoulder: { x: 0.24, y: 0.55, z: 0 },
    height: 1.82,
  },
  can: {
    id: 'can', color: '#13b5a6', accent: '#f2efe6', shoe: '#e5372b',
    hipH: 0.5, legLen: 0.42, armLen: 0.46,
    eye: { x: 0.12, y: 0.8, z: -0.32, r: 0.105 },
    mouth: { y: 0.62, z: -0.34 },
    shoulder: { x: 0.35, y: 0.62, z: 0 },
    height: 1.86,
  },
  nut: {
    id: 'nut', color: '#e8458b', accent: '#5a1e3a', shoe: '#ffc72c',
    hipH: 0.5, legLen: 0.42, armLen: 0.44,
    eye: { x: 0.14, y: 0.76, z: -0.24, r: 0.1 },
    mouth: { y: 0.31, z: -0.05 },
    shoulder: { x: 0.48, y: 0.43, z: 0 },
    height: 1.42,
  },
};

const LIMB = '#2a2c31';
const GLOVE = '#fbfbf7';

function buildEye(b: MeshBuilder, spec: CharacterSpec, side: number): void {
  b.node = side < 0 ? CH.eyeL : CH.eyeR;
  b.setColor('#ffffff');
  b.sphere(spec.eye.r, 8, 12, true);
  b.node = side < 0 ? CH.pupilL : CH.pupilR;
  b.setColor('#141518');
  b.push().translate(0, 0, -spec.eye.r * 0.78).scale(1, 1, 0.6).sphere(spec.eye.r * 0.46, 6, 10, true).pop();
  b.setColor('#ffffff', 255);
  b.push().translate(spec.eye.r * 0.16, spec.eye.r * 0.2, -spec.eye.r * 0.97).sphere(spec.eye.r * 0.13, 4, 6, true).pop();
}

function buildLimbs(b: MeshBuilder, spec: CharacterSpec): void {
  for (const side of [-1, 1]) {
    // 手臂（軟管）
    b.node = side < 0 ? CH.armL : CH.armR;
    b.setColor(LIMB);
    b.push().translate(0, -spec.armLen, 0).cylinder(0.038, 0.042, spec.armLen, 8, { smooth: true, capTop: false, capBottom: false }).pop();
    b.sphere(0.05, 4, 8, true);
    // 手套
    b.node = side < 0 ? CH.handL : CH.handR;
    b.setColor(GLOVE);
    b.push().scale(1, 0.85, 1.1).sphere(0.085, 6, 10, true).pop();
    b.push().translate(side * -0.06, 0.02, -0.04).sphere(0.035, 4, 6, true).pop();
    b.push().translate(0, 0.07, 0).cylinder(0.06, 0.065, 0.05, 10, { smooth: true }).pop();
    // 腿
    b.node = side < 0 ? CH.legL : CH.legR;
    b.setColor(LIMB);
    b.push().translate(0, -spec.legLen, 0).cylinder(0.045, 0.045, spec.legLen, 8, { smooth: true, capTop: false, capBottom: false }).pop();
    // 鞋子
    b.node = side < 0 ? CH.footL : CH.footR;
    b.setColor(spec.shoe);
    b.bevelBox(0.19, 0.13, 0.3, 0.04, 0, 0.0, -0.05);
    b.setColor('#f4f1ea');
    b.boxMinMax(-0.095, -0.07, -0.2, 0.095, -0.04, 0.1);
  }
}

function buildCone(b: MeshBuilder, s: CharacterSpec): void {
  b.node = CH.body;
  b.setColor('#2a2c31');
  b.bevelBox(0.84, 0.08, 0.84, 0.02, 0, 0.04, 0);
  b.setColor(s.color);
  b.push().translate(0, 0.08, 0).cylinder(0.36, 0.05, 1.17, 20, { smooth: true }).pop();
  b.setColor(s.accent);
  const ring = (y0: number, y1: number) => {
    const r = (y: number) => 0.36 - (0.31 * (y - 0.08)) / 1.17 + 0.006;
    b.push().translate(0, y0, 0).cylinder(r(y0), r(y1), y1 - y0, 20, { smooth: true, capTop: false, capBottom: false }).pop();
  };
  ring(0.4, 0.52);
  ring(0.74, 0.82);
  b.setColor(s.color);
  b.push().translate(0, 1.25, 0).sphere(0.05, 4, 8, true).pop();
  // 嘴巴：小小的微笑
  b.node = CH.mouth;
  b.setColor('#3a1610');
  for (let k = -2; k <= 2; k++) {
    const a = k * 0.28;
    b.push().translate(Math.sin(a) * 0.06, -Math.cos(a) * 0.02 + 0.02, 0).box(0.03, 0.022, 0.02).pop();
  }
  b.node = CH.extra;
}

function buildCan(b: MeshBuilder, s: CharacterSpec): void {
  b.node = CH.body;
  b.setColor('#0d7f75');
  b.cylinder(0.33, 0.33, 0.06, 20, { smooth: true });
  b.setColor(s.color);
  b.push().translate(0, 0.06, 0).cylinder(0.33, 0.33, 0.86, 20, { smooth: true, capTop: false }).pop();
  b.setColor(s.accent);
  b.push().translate(0, 0.3, 0).cylinder(0.335, 0.335, 0.26, 20, { smooth: true, capTop: false, capBottom: false }).pop();
  b.setColor('#e5372b');
  b.push().translate(0, 0.4, 0).cylinder(0.338, 0.338, 0.05, 20, { smooth: true, capTop: false, capBottom: false }).pop();
  b.setColor('#0d7f75');
  b.push().translate(0, 0.9, 0).cylinder(0.335, 0.335, 0.05, 20, { smooth: true }).pop();
  b.setColor(s.color);
  b.push().translate(0, 0.95, 0).scale(1, 0.32, 1).sphere(0.33, 6, 20, true).pop();
  // 把手（背面）
  b.setColor('#0d7f75');
  b.push().translate(0, 0.62, 0.33).rotateZ(Math.PI / 2).torus(0.16, 0.03, 12, 5).pop();
  // 噴嘴
  b.node = CH.extra;
  b.setColor('#9aa1a9');
  b.push().translate(0.06, 1.0, -0.05).rotateX(-0.75).cylinder(0.04, 0.022, 0.42, 8, { smooth: true }).pop();
  b.node = CH.mouth;
  b.setColor('#0a3c37');
  b.push().scale(1, 0.55, 0.4).sphere(0.06, 4, 8, true).pop();
}

function buildNut(b: MeshBuilder, s: CharacterSpec): void {
  b.node = CH.body;
  const cy = 0.43, R = 0.5, rIn = 0.2, t = 0.21;
  const seg = 24;
  // 六角形外框上的點（平頂，左右是頂點）
  const hexR = (a: number): number => {
    const sector = Math.PI / 3;
    let x = ((a % sector) + sector) % sector - sector / 2;
    return (R * Math.cos(Math.PI / 6)) / Math.cos(x);
  };
  b.setColor(s.color);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const o0 = [Math.cos(a0) * hexR(a0), cy + Math.sin(a0) * hexR(a0)], o1 = [Math.cos(a1) * hexR(a1), cy + Math.sin(a1) * hexR(a1)];
    const i0 = [Math.cos(a0) * rIn, cy + Math.sin(a0) * rIn], i1 = [Math.cos(a1) * rIn, cy + Math.sin(a1) * rIn];
    b.setColor(s.color);
    // 正面（-Z）、背面（+Z）
    b.quad([o0[0], o0[1], -t], [i0[0], i0[1], -t], [i1[0], i1[1], -t], [o1[0], o1[1], -t]);
    b.quad([o1[0], o1[1], t], [i1[0], i1[1], t], [i0[0], i0[1], t], [o0[0], o0[1], t]);
    // 外側
    b.setColor('#c93374');
    b.quad([o0[0], o0[1], -t], [o1[0], o1[1], -t], [o1[0], o1[1], t], [o0[0], o0[1], t]);
    // 內孔（嘴巴內部，深色）
    b.setColor(s.accent);
    b.quad([i0[0], i0[1], t], [i1[0], i1[1], t], [i1[0], i1[1], -t], [i0[0], i0[1], -t]);
  }
  // 倒角亮邊
  b.setColor('#ff7fb2');
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    b.push().translate(Math.cos(a) * R * 0.98, cy + Math.sin(a) * R * 0.98, -t - 0.005).box(0.05, 0.05, 0.01).pop();
  }
  // 孔裡的舌頭
  b.node = CH.mouth;
  b.setColor('#ff5a6e');
  b.push().scale(1.4, 0.5, 1.2).sphere(0.08, 4, 8, true).pop();
  b.node = CH.extra;
}

export function buildCharacterMesh(id: CharacterId): MeshData {
  const spec = CHARACTER_SPECS[id];
  const b = new MeshBuilder();
  if (id === 'cone') buildCone(b, spec);
  else if (id === 'can') buildCan(b, spec);
  else buildNut(b, spec);
  buildEye(b, spec, -1);
  buildEye(b, spec, 1);
  buildLimbs(b, spec);
  return b.build();
}

/** 嘴巴節點在 body 內的位置（各角色不同） */
function mouthPos(spec: CharacterSpec): [number, number, number] {
  return [0, spec.mouth.y, spec.mouth.z];
}

export interface CharacterPose {
  time: number;
  /** 0..1 走路強度 */
  move: number;
  walkPhase: number;
  crouch: number;
  seated: boolean;
  /** 0..1 互動長按進度 */
  hold: number;
  pitch: number;
  blink: number;
  /** 連線中斷時縮起來 */
  idleSlump: number;
}

export function makeCharacterPose(): CharacterPose {
  return { time: 0, move: 0, walkPhase: 0, crouch: 0, seated: false, hold: 0, pitch: 0, blink: 0, idleSlump: 0 };
}

const L = Array.from({ length: CHAR_NODE_COUNT }, () => new Float64Array(16));
const W = Array.from({ length: CHAR_NODE_COUNT }, () => new Float64Array(16));

/** 計算角色各節點（模型空間）矩陣，寫入 out（每節點 16 floats） */
export function poseCharacter(out: Float32Array, spec: CharacterSpec, p: CharacterPose): void {
  const t = p.time;
  const mv = p.move;
  const ph = p.walkPhase;
  const crouchDrop = p.crouch * 0.3;
  const seated = p.seated;
  const breathe = 1 + Math.sin(t * 2.1) * 0.015;
  const bob = Math.abs(Math.sin(ph)) * 0.05 * mv;
  let hipY = spec.hipH - crouchDrop + bob;
  if (seated) hipY = 0.95 - 0.4 + 0.03;
  const lean = p.pitch * 0.08 + mv * 0.06 + p.crouch * 0.12;
  m4fromTRS(L[CH.root], 0, 0, 0, 0, 0, 0);
  m4fromTRS(L[CH.hips], 0, hipY, seated ? 0.05 : 0, seated ? 0 : -lean, 0, Math.sin(ph) * 0.04 * mv);
  const squash = 1 - p.crouch * 0.08 - p.idleSlump * 0.1;
  m4fromTRS(L[CH.body], 0, 0, 0, 0, 0, 0, 1 + p.crouch * 0.05, squash * breathe, 1 + p.crouch * 0.05);

  // 眼睛：眨眼時 Y 縮小；瞳孔隨俯仰轉動
  const eyeSy = 1 - p.blink * 0.88;
  m4fromTRS(L[CH.eyeL], -spec.eye.x, spec.eye.y, spec.eye.z, 0, 0, 0, 1, eyeSy, 1);
  m4fromTRS(L[CH.eyeR], spec.eye.x, spec.eye.y, spec.eye.z, 0, 0, 0, 1, eyeSy, 1);
  const look = Math.max(-0.6, Math.min(0.6, p.pitch * 0.7));
  m4fromTRS(L[CH.pupilL], 0, 0, 0, look, 0.12, 0);
  m4fromTRS(L[CH.pupilR], 0, 0, 0, look, -0.12, 0);
  m4fromTRS(L[CH.lidL], 0, 0, 0, 0, 0, 0, 0, 0, 0);
  m4fromTRS(L[CH.lidR], 0, 0, 0, 0, 0, 0, 0, 0, 0);
  const mp = mouthPos(spec);
  const mouthOpen = 1 + p.hold * 0.6;
  m4fromTRS(L[CH.mouth], mp[0], mp[1], mp[2], 0, 0, 0, 1, mouthOpen, 1);
  m4fromTRS(L[CH.extra], 0, 0, 0, Math.sin(t * 3) * 0.04 * (1 + mv), 0, 0);

  // 手臂：走路擺動；長按互動時右手往前伸；坐著時雙手握方向盤
  const swing = Math.sin(ph) * 0.55 * mv;
  let armLx = swing, armRx = -swing;
  let armLz = -0.25, armRz = 0.25;
  if (p.crouch > 0) { armLz -= p.crouch * 0.4; armRz += p.crouch * 0.4; }
  if (p.hold > 0) {
    armRx = -1.25 - Math.sin(t * 22) * 0.08 * p.hold;
    armRz = 0.1;
  }
  if (seated) { armLx = -1.25; armRx = -1.25; armLz = -0.1; armRz = 0.1; }
  if (p.idleSlump > 0) { armLz = -0.05; armRz = 0.05; armLx = 0.2; armRx = 0.2; }
  m4fromTRS(L[CH.armL], -spec.shoulder.x, spec.shoulder.y, spec.shoulder.z, armLx, 0, armLz);
  m4fromTRS(L[CH.armR], spec.shoulder.x, spec.shoulder.y, spec.shoulder.z, armRx, 0, armRz);
  m4fromTRS(L[CH.handL], 0, -spec.armLen, 0, 0, 0, 0);
  m4fromTRS(L[CH.handR], 0, -spec.armLen, 0, 0, 0, 0);

  // 腿：從髖部往下到地面；蹲下時縮短並外八；坐下時往前伸
  const legScale = seated ? 1 : Math.max(0.3, (hipY - 0.07) / spec.legLen);
  const legSwing = Math.sin(ph) * 0.6 * mv;
  for (const side of [-1, 1] as const) {
    const idx = side < 0 ? CH.legL : CH.legR;
    const fIdx = side < 0 ? CH.footL : CH.footR;
    if (seated) {
      m4fromTRS(L[idx], side * 0.13, hipY - 0.05, 0.05, -1.45, 0, 0);
    } else {
      const sw = side < 0 ? legSwing : -legSwing;
      m4fromTRS(L[idx], side * 0.14, hipY, 0, sw, 0, side * p.crouch * 0.25, 1, legScale, 1);
    }
    // 鞋子要抵銷腿的縮放與擺動，維持水平
    const inv = 1 / legScale;
    const footRot = seated ? 1.45 : -(side < 0 ? legSwing : -legSwing);
    m4fromTRS(L[fIdx], 0, -spec.legLen, 0, footRot, 0, 0, 1, seated ? 1 : inv, 1);
  }

  // 傳播到模型空間
  for (let i = 0; i < CHAR_NODE_COUNT; i++) {
    const par = PARENT[i];
    if (par < 0) W[i].set(L[i]);
    else m4mul(W[i], W[par], L[i]);
    const o = i * 16;
    const w = W[i];
    for (let k = 0; k < 16; k++) out[o + k] = w[k];
  }
}

/** 第一人稱手部（viewmodel）：右手、左手兩個節點 */
export function buildHandsMesh(color: string): MeshData {
  const b = new MeshBuilder();
  for (const [node, side] of [[1, 1], [2, -1]] as const) {
    b.node = node;
    // 袖子（角色顏色）
    b.setColor(color);
    b.push().translate(0, 0, 0.05).rotateX(Math.PI / 2).cylinder(0.055, 0.066, 0.26, 10, { smooth: true }).pop();
    // 手套
    b.setColor(GLOVE);
    b.push().translate(0, 0, -0.02).scale(1, 0.8, 1.15).sphere(0.075, 6, 10, true).pop();
    for (let f = 0; f < 3; f++) {
      b.push().translate(side * (-0.035 + f * 0.035), -0.005, -0.1).rotateX(-0.3).scale(1, 1, 1.6).sphere(0.024, 4, 6, true).pop();
    }
    b.push().translate(side * -0.07, 0.01, -0.05).scale(1, 1, 1.5).sphere(0.025, 4, 6, true).pop();
    b.push().translate(0, 0, 0.05).rotateX(Math.PI / 2).cylinder(0.075, 0.07, 0.05, 10, { smooth: true }).pop();
  }
  return b.build();
}
