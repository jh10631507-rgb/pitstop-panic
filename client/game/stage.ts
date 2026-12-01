/**
 * 繪製一幀：車、角色、世界、天空、招牌、陰影、玻璃、第一人稱手部。
 * 繪製順序考慮 early-z：相機大多在車內，所以先畫車。
 */
import type { Renderer, GpuMesh, NodeBlock, Camera, TexMesh, Lighting } from '../render/gl.ts';
import { quadVerts } from '../render/gl.ts';
import { m4, m4mul, m4fromQuatTrans, m4fromTRS } from '../render/mat4.ts';
import { buildCarMeshes, poseCar, CAR_NODE_COUNT, COLUMN_TILT } from '../scene/car.ts';
import { DRIVER_SEAT, TETHER_HITCH } from '../../shared/carLayout.ts';
import { buildPropsMesh, PROP_NODE_COUNT, PN, ROPE_SLOTS, hideAll, placeNode, placeToolOnRack, placeKits, placeRope, placeFire, placeMud } from '../scene/props.ts';
import { HOLDER_RACK, HOLDER_DROPPED, BODY_HOOD, BODY_MUD, ENGINE_FIRE } from '../../shared/parts.ts';
import type { CarParts } from '../../shared/parts.ts';
import { buildCharacterMesh, buildHandsMesh, poseCharacter, makeCharacterPose, CHARACTER_SPECS, CHAR_NODE_COUNT, CH } from '../scene/characters.ts';
import type { CharacterPose } from '../scene/characters.ts';
import type { World } from '../scene/world.ts';
import type { CharacterId } from '../../shared/protocol.ts';
import { CHARACTER_IDS } from '../../shared/protocol.ts';
import type { Quat } from '../../shared/math.ts';
import { quat } from '../../shared/math.ts';
import { MeshBuilder } from '../render/mesh.ts';

export interface CarRender {
  px: number; py: number; pz: number;
  q: Quat;
  comp: number[];
  spin: number[];
  steer: number;
  speed: number;
  /** 零件與工具狀態（Phase 2）；沒有時不畫道具 */
  parts?: CarParts | null;
}

/** 無人機（Phase 4），車輛本地座標；state 0 = 不畫 */
export interface DroneRender { state: number; x: number; y: number; z: number; blink: boolean }

export interface ActorRender {
  id: number;
  character: CharacterId;
  /** 車輛本地座標 */
  x: number; y: number; z: number;
  yaw: number;
  pitch: number;
  crouch: boolean;
  seated: boolean;
  hold: number;
  connected: boolean;
  visible: boolean;
  /** 手上工具（TOOL_IDS 索引，-1 = 沒有） */
  tool?: number;
  /** 被甩飛、由安全繩拖在車後 */
  tethered?: boolean;
}

interface ActorAnim {
  pose: CharacterPose;
  block: NodeBlock;
  lastX: number;
  lastZ: number;
  crouch: number;
  nextBlink: number;
  blinkT: number;
}

export interface ViewmodelState {
  visible: boolean;
  character: CharacterId;
  walk: number;
  phase: number;
  hold: number;
  seated: boolean;
  steer: number;
  crouch: number;
  /** 手上工具（TOOL_IDS 索引，-1 = 沒有） */
  tool?: number;
}

export const LIGHTING: Lighting = {
  sunDir: [-0.78, 0.36, 0.3],
  sunColor: [1.05, 0.88, 0.7],
  ambient: 0.58,
  sky: [0.62, 0.68, 0.9],
  ground: [0.5, 0.42, 0.44],
  fog: [0.94, 0.75, 0.66],
  fogStart: 140,
  fogEnd: 980,
  exposure: 1.0,
  zenith: [0.22, 0.36, 0.66],
  horizon: [0.99, 0.79, 0.64],
  sunTint: [1.0, 0.84, 0.58],
  mountainNear: [0.56, 0.47, 0.6],
  mountainFar: [0.76, 0.62, 0.68],
};

export class Stage {
  readonly r: Renderer;
  private car: GpuMesh;
  private carGlass: GpuMesh;
  private carNodes: NodeBlock;
  private chars = new Map<CharacterId, GpuMesh>();
  private hands = new Map<CharacterId, GpuMesh>();
  private handsBlock: NodeBlock;
  private actors = new Map<number, ActorAnim>();
  private shadow: TexMesh;
  private smallShadow: TexMesh;
  private carM = m4();
  private tmp = m4();
  private tmp2 = m4();
  private local = m4();
  private time = 0;
  private props: GpuMesh;
  private propsBlock: NodeBlock;
  private vmPropsBlock: NodeBlock;
  private hoodOpen = 0;
  private droneMesh: GpuMesh;
  private droneRotor: GpuMesh;
  drone: DroneRender | null = null;
  world: World | null = null;

  private paintId = 'blue';
  /** 換車漆（Phase 5）：重建車身網格 */
  setPaint(p: { id: string; color: string; dark: string }): void {
    if (p.id === this.paintId) return;
    this.paintId = p.id;
 const cm = buildCarMeshes(p);
    this.r.deleteMesh(this.car); this.r.deleteMesh(this.carGlass);
    this.car = this.r.createMesh(cm.body);
    this.carGlass = this.r.createMesh(cm.glass);
  }

  constructor(r: Renderer) {
    this.r = r;
    const cm = buildCarMeshes();
    this.car = r.createMesh(cm.body);
    this.carGlass = r.createMesh(cm.glass);
    this.carNodes = r.createNodeBlock(CAR_NODE_COUNT);
    for (const id of CHARACTER_IDS) {
      this.chars.set(id, r.createMesh(buildCharacterMesh(id)));
      this.hands.set(id, r.createMesh(buildHandsMesh(CHARACTER_SPECS[id].color)));
    }
    this.handsBlock = r.createNodeBlock(3);
    this.props = r.createMesh(buildPropsMesh());
    this.propsBlock = r.createNodeBlock(PROP_NODE_COUNT);
    this.vmPropsBlock = r.createNodeBlock(PROP_NODE_COUNT);
    this.shadow = r.createTexMesh(quadVerts(2.9, 5.6));
    this.smallShadow = r.createTexMesh(quadVerts(0.8, 0.8));
    const dm = new MeshBuilder();
    dm.setColor('#2b2f3a').bevelBox(0.7, 0.18, 0.7, 0.05);
    dm.setColor('#e8452c', 0.9).box(0.16, 0.08, 0.16, 0, -0.13, 0);
    for (const [ax, az] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) {
      dm.setColor('#4a505c').box(0.5, 0.05, 0.06, ax / 2, 0.02, az / 2);
      dm.push().translate(ax, 0.06, az).setColor('#3a3e48').cylinder(0.05, 0.05, 0.1, 8).pop();
    }
    dm.setColor('#f2c230').box(0.3, 0.2, 0.3, 0, -0.26, 0);
    this.droneMesh = r.createMesh(dm.build());
    const rm = new MeshBuilder();
    rm.setColor('#c9d1db').box(0.56, 0.015, 0.07);
    rm.box(0.07, 0.015, 0.56);
    this.droneRotor = r.createMesh(rm.build());
    r.setLighting(LIGHTING);
  }

  private drawDrone(d: DroneRender): void {
    const r = this.r;
    const tilt = d.state === 3 ? this.time * 6 : Math.sin(this.time * 3) * 0.06;
    m4fromTRS(this.local, d.x, d.y, d.z, tilt, this.time * 0.4, tilt * 0.5);
    m4mul(this.tmp, this.carM, this.local);
    r.draw(this.droneMesh, this.tmp, null, { outline: true });
    for (const [ax, az] of [[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]]) {
      m4fromTRS(this.local, ax, 0.13, az, 0, this.time * 40 + ax * 3, 0);
      m4mul(this.tmp2, this.tmp, this.local);
      r.draw(this.droneRotor, this.tmp2, null, {});
    }
  }

  private actor(id: number): ActorAnim {
    let a = this.actors.get(id);
    if (!a) {
      a = { pose: makeCharacterPose(), block: this.r.createNodeBlock(CHAR_NODE_COUNT), lastX: NaN, lastZ: NaN, crouch: 0, nextBlink: 1 + Math.random() * 3, blinkT: -1 };
      this.actors.set(id, a);
    }
    return a;
  }

  /** 角色頭頂（世界座標相對相機），用於名牌 */
  headOffset(character: CharacterId): number {
    return CHARACTER_SPECS[character].height + 0.18;
  }

  /**
   * 繪製一幀。actors 中 visible = false 的（本機第一人稱）不畫身體，但仍保留動畫狀態。
   */
  draw(cam: Camera, car: CarRender, actors: ActorRender[], vm: ViewmodelState | null, dt: number): void {
    const r = this.r;
    this.time += dt;
    r.setCamera(cam);
    const fog = LIGHTING.fog;
    r.begin([fog[0], fog[1], fog[2]]);

    // ── 車 ──
    m4fromQuatTrans(this.carM, car.q, car.px - cam.x, car.py - cam.y, car.pz - cam.z);
    const parts = car.parts ?? null;
    this.hoodOpen += ((parts && (parts.body & BODY_HOOD) ? 1 : 0) - this.hoodOpen) * Math.min(1, dt * 6);
    poseCar(this.carNodes.data, { comp: car.comp, spin: car.spin, steer: car.steer, speed: car.speed, hoodOpen: this.hoodOpen });
    r.uploadNodes(this.carNodes);
    r.draw(this.car, this.carM, this.carNodes, { outline: true });

    // ── 角色 ──
    for (const a of actors) {
      const anim = this.actor(a.id);
      const spec = CHARACTER_SPECS[a.character];
      // 由位移估計走路速度（車輛本地座標，不受車速影響）
      let speed = 0;
      if (!Number.isNaN(anim.lastX) && dt > 0) speed = Math.hypot(a.x - anim.lastX, a.z - anim.lastZ) / dt;
      anim.lastX = a.x; anim.lastZ = a.z;
      const p = anim.pose;
      const target = Math.min(1, speed / 2.5);
      p.move += (target - p.move) * Math.min(1, dt * 10);
      p.walkPhase += dt * (4 + speed * 3.2) * (p.move > 0.05 ? 1 : 0);
      anim.crouch += ((a.crouch ? 1 : 0) - anim.crouch) * Math.min(1, dt / 0.12);
      p.crouch = anim.crouch;
      p.seated = a.seated;
      p.hold = a.hold;
      p.pitch = a.pitch;
      p.time = this.time + a.id * 1.7;
      p.idleSlump = a.connected ? 0 : 1;
      anim.nextBlink -= dt;
      if (anim.nextBlink <= 0) { anim.blinkT = 0; anim.nextBlink = 2 + Math.random() * 3.5; }
      if (anim.blinkT >= 0) {
        anim.blinkT += dt;
        p.blink = anim.blinkT < 0.07 ? anim.blinkT / 0.07 : anim.blinkT < 0.14 ? 1 - (anim.blinkT - 0.07) / 0.07 : 0;
        if (anim.blinkT > 0.14) anim.blinkT = -1;
      } else p.blink = 0;
      if (!a.visible) continue;
      poseCharacter(anim.block.data, spec, p);
      r.uploadNodes(anim.block);
      m4fromTRS(this.local, a.x, a.y, a.z, 0, a.yaw, 0);
      m4mul(this.tmp, this.carM, this.local);
      const mesh = this.chars.get(a.character)!;
      r.draw(mesh, this.tmp, anim.block, { outline: true });
    }

    // ── 道具：工具、修補包、安全繩、火焰、泥巴 ──
    if (parts) this.drawProps(parts, actors);
    if (this.drone && this.drone.state !== 0) this.drawDrone(this.drone);

    // ── 世界與天空 ──
    if (this.world) this.world.draw(cam);
    r.drawSky();
    if (this.world) this.world.drawSigns(cam);

    // ── 陰影貼花 ──
    m4fromTRS(this.local, 0, 0.03, 0, -Math.PI / 2, 0, 0);
    m4mul(this.tmp, this.carM, this.local);
    r.drawTex(this.shadow, this.tmp, null, [0.08, 0.06, 0.1, 0.55], 1);
    for (const a of actors) {
      if (!a.visible || a.seated) continue;
      m4fromTRS(this.local, a.x, a.y + 0.012, a.z, -Math.PI / 2, 0, 0);
      m4mul(this.tmp, this.carM, this.local);
      r.drawTex(this.smallShadow, this.tmp, null, [0.05, 0.04, 0.08, 0.45], 1);
    }

    // ── 駕駛中：雙手握在方向盤上（跟著方向盤轉） ──
    if (vm && vm.visible && vm.seated) this.drawWheelHands(car, vm);

    // ── 玻璃 ──
    r.drawTransparent(this.carGlass, this.carM, this.carNodes, [0.75, 0.9, 1.0, 0.16]);

    // ── 第一人稱手部（站立時，畫在最上層） ──
    if (vm && vm.visible && !vm.seated) this.drawViewmodel(cam, vm);
    r.end();
  }

  private drawProps(parts: CarParts, actors: ActorRender[]): void {
    const d = this.propsBlock.data;
    hideAll(d);
    d[0] = d[5] = d[10] = d[15] = 1;
    for (let i = 0; i < parts.tools.length; i++) {
      const t = parts.tools[i];
      if (t.holder === HOLDER_RACK) placeToolOnRack(d, i);
      else if (t.holder === HOLDER_DROPPED) placeNode(d, PN.tool0 + i, t.x, t.y + 0.04, t.z, 0, i, 0, 0.9);
      else {
        const a = actors.find((x) => x.id === t.holder);
        if (!a || !a.visible || a.tethered) continue;
        // 右手前方（角色朝 -Z，yaw 旋轉）
        const h = this.headOffset(a.character) * 0.55 - (a.crouch ? 0.3 : 0);
        const ox = 0.26, oz = -0.22;
        const c = Math.cos(a.yaw), sn = Math.sin(a.yaw);
        placeNode(d, PN.tool0 + i, a.x + ox * c + oz * sn, a.y + h, a.z - ox * sn + oz * c, 0, a.yaw, 0);
      }
    }
    placeKits(d, parts.kits);
    let rope = 0;
    for (const a of actors) {
      if (!a.tethered || rope >= ROPE_SLOTS) continue;
      placeRope(d, rope++, TETHER_HITCH.x, TETHER_HITCH.y, TETHER_HITCH.z, a.x, a.y + 0.9, a.z);
    }
    if (parts.engine & ENGINE_FIRE) placeFire(d, this.time);
    if (parts.body & BODY_MUD) placeMud(d);
    this.r.uploadNodes(this.propsBlock);
    this.r.draw(this.props, this.carM, this.propsBlock, { outline: true });
  }

  private wheelM = m4();
  private handM = m4();

  /** 方向盤 10 點與 2 點位置的手；袖子指向駕駛肩膀 */
  private drawWheelHands(car: CarRender, vm: ViewmodelState): void {
    const d = this.handsBlock.data;
    m4fromTRS(this.wheelM, DRIVER_SEAT.wheelX, DRIVER_SEAT.wheelY, DRIVER_SEAT.wheelZ, COLUMN_TILT, 0, 0);
    m4fromTRS(this.tmp2, 0, 0, 0, 0, -car.steer * 2.4, 0);
    m4mul(this.wheelM, this.wheelM, this.tmp2);
    for (const [node, side] of [[1, 1], [2, -1]] as const) {
      const lx = side * 0.173, lz = -0.1, ly = 0.03;
      const w = this.wheelM;
      const px = w[0] * lx + w[4] * ly + w[8] * lz + w[12];
      const py = w[1] * lx + w[5] * ly + w[9] * lz + w[13];
      const pz = w[2] * lx + w[6] * ly + w[10] * lz + w[14];
      // 肩膀位置（車輛本地座標）
      const sx = DRIVER_SEAT.x + side * 0.24, sy = 1.32, sz = DRIVER_SEAT.z + 0.12;
      let zx = sx - px, zy = sy - py, zz = sz - pz;
      const zl = Math.hypot(zx, zy, zz) || 1;
      zx /= zl; zy /= zl; zz /= zl;
      // X = up × Z，Y = Z × X
      let xx = zz, xy = 0, xz = -zx;
      const xl = Math.hypot(xx, xy, xz) || 1;
      xx /= xl; xz /= xl;
      const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
      const s = 0.72;
      const o = node * 16;
      d[o] = xx * s; d[o + 1] = xy * s; d[o + 2] = xz * s; d[o + 3] = 0;
      d[o + 4] = yx * s; d[o + 5] = yy * s; d[o + 6] = yz * s; d[o + 7] = 0;
      d[o + 8] = zx * s; d[o + 9] = zy * s; d[o + 10] = zz * s; d[o + 11] = 0;
      d[o + 12] = px; d[o + 13] = py; d[o + 14] = pz; d[o + 15] = 1;
    }
    this.r.uploadNodes(this.handsBlock);
    this.r.draw(this.hands.get(vm.character)!, this.carM, this.handsBlock, { outline: true });
  }

  private drawViewmodel(cam: Camera, vm: ViewmodelState): void {
    const r = this.r;
    r.beginViewmodel(cam, 62 * Math.PI / 180);
    const d = this.handsBlock.data;
    const bobX = Math.cos(vm.phase) * 0.012 * vm.walk;
    const bobY = Math.abs(Math.sin(vm.phase)) * 0.016 * vm.walk;
    const reach = vm.hold;
    const t = this.time;
    // 右手（節點 1）、左手（節點 2），座標為相機空間：-Z 前方
    const sway = Math.sin(t * 1.3) * 0.004;
    const crouchY = vm.crouch * 0.03;
    m4fromTRS(this.local, 0.24 + bobX, -0.3 - bobY + sway + crouchY + reach * 0.07, -0.6 - reach * 0.16, -0.18 - reach * 0.3, -0.18, 0.1, 0.78, 0.78, 0.78);
    d.set(this.local, 16);
    m4fromTRS(this.local, -0.26 + bobX, -0.33 + bobY * 0.6 - sway + crouchY, -0.64, -0.16, 0.2, -0.1, 0.78, 0.78, 0.78);
    d.set(this.local, 32);
    r.uploadNodes(this.handsBlock);
    // 手部模型矩陣 = 相機旋轉（相機在原點）
    m4copyRot(this.tmp2, cam.rot);
    r.draw(this.hands.get(vm.character)!, this.tmp2, this.handsBlock, {});
    if (vm.tool !== undefined && vm.tool >= 0) {
      const pd = this.vmPropsBlock.data;
      hideAll(pd);
      placeNode(pd, PN.tool0 + vm.tool, 0.22 + bobX, -0.24 - bobY + crouchY + reach * 0.07, -0.66 - reach * 0.16, -0.25 - reach * 0.4, -1.1, 0.25, 1.15);
      r.uploadNodes(this.vmPropsBlock);
      r.draw(this.props, this.tmp2, this.vmPropsBlock, {});
    }
  }

  dropActor(id: number): void {
    this.actors.delete(id);
  }

  get actorIds(): number[] {
    return [...this.actors.keys()];
  }
}

function m4copyRot(o: Float64Array, rot: Float64Array): void {
  for (let i = 0; i < 16; i++) o[i] = rot[i];
  o[12] = o[13] = o[14] = 0;
  o[15] = 1;
}

export const ZERO_QUAT = quat();
export { CH };
