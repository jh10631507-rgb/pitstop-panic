/**
 * 一場比賽的客戶端狀態：30 Hz 輸入 tick（預測＋送出）、快照插值、攝影機、HUD 資料。
 */
import type { RaceStartInfo, Snapshot, RoomPhase, CharacterId, RaceResult, Role } from '../../shared/protocol.ts';
import { BTN, PF, CF, ACT, PHASE_FROM_CODE, makeInputFrame, encodeInput, quantizeInput, INPUT_BYTES, DRONE_STATE } from '../../shared/protocol.ts';
import { DRONE, IMPOSTOR } from '../../shared/config.ts';
import type { DroneRender } from './stage.ts';
import type { SnapPlayer } from '../../shared/protocol.ts';
import { SIM_DT, PLAYER, INTERACT, RACE, NET, TETHER, SEAT } from '../../shared/config.ts';
import { pickTarget, targetFault, FAULT_SPEC, TARGETS, TOOL_IDS, HOLDER_RACK, HOLDER_DROPPED, makeCarParts, copyCarParts } from '../../shared/parts.ts';
import type { CarParts, FaultId, ToolId } from '../../shared/parts.ts';
import { DRIVER_SEAT, CAR } from '../../shared/carLayout.ts';
import { inSeatRange, findGrip } from '../../shared/player.ts';
import { quat, clamp } from '../../shared/math.ts';
import { SnapshotBuffer, makeInterpState } from '../net/interp.ts';
import { LocalPredictor } from '../net/prediction.ts';
import { VehiclePredictor } from '../net/vehiclePrediction.ts';
import type { NetLike } from '../net/types.ts';
import { TutorialTracker } from './tutorial.ts';
import type { Renderer, Camera } from '../render/gl.ts';
import { World } from '../scene/world.ts';
import type { Stage, CarRender, ActorRender, ViewmodelState } from './stage.ts';
import type { Input, Controls } from './input.ts';
import { firstPerson, makeCamera, Shake } from './camera.ts';
import { audio, vibrate } from '../core/audio.ts';
import { WHEEL } from '../../shared/carLayout.ts';

export type Prompt =
  | { kind: 'seat'; progress: number }
  /** 駕駛座有人：輕按請求讓位、長按強行搶奪 */
  | { kind: 'seatBusy'; progress: number; requested: boolean; cooldown: boolean }
  /** 駕駛中；request = 有人請求讓位（名字） */
  | { kind: 'exit'; request: string | null }
  | { kind: 'tool'; tool: ToolId; action: 'take' | 'return' | 'busy' }
  | { kind: 'kit'; progress: number; left: number; full: boolean }
  | { kind: 'repair'; fault: FaultId; tool: ToolId | null; ok: boolean; progress: number }
  | { kind: 'rescue'; progress: number; name: string }
  /** 站在車頂、無人機在附近：按互動鍵打它 */
  | { kind: 'swat'; hits: number; lookUp: boolean }
  | null;

/** 內鬼技能提示（只有內鬼看得到） */
export type SkillHint =
  | { kind: 'cut'; name: string; progress: number; cd: number }
  | { kind: 'sabotage'; target: string; progress: number; cd: number }
  | { kind: 'drone'; cd: number }
  | null;

export interface RaceHud {
  phase: RoomPhase;
  countdown: number;
  raceTime: number;
  toFinish: number;
  progress: number;
  speedKmh: number;
  hp: number;
  seated: boolean;
  crouch: boolean;
  prompt: Prompt;
  launch: boolean;
  noDriver: boolean;
  driverHint: boolean;
  rtt: number;
  reconnecting: boolean;
  // ── Phase 2 ──
  parts: CarParts;
  /** 手上的工具 */
  tool: ToolId | null;
  /** 抓握中／附近有抓握點 */
  grip: boolean;
  gripAvail: boolean;
  /** 被推到車身外緣（快被甩飛） */
  edge: boolean;
  /** 被甩飛：爬回進度、重生倒數（秒） */
  tether: { progress: number; sec: number } | null;
  /** 被甩飛的隊友名字（提示可以救援） */
  overboard: string[];
  // ── Phase 3、4 ──
  role: Role;
  hasImpostor: boolean;
  skill: SkillHint;
  /** 內鬼技能冷卻（秒） */
  skillCd: number;
  /** 我的安全繩被剪斷 */
  ropeCut: boolean;
  drone: { state: number; timer: number; hits: number };
  /** 崩塌線落後距離 (m)；null = 沒有 */
  collapseGap: number | null;
}

export class RaceSession {
  readonly info: RaceStartInfo;
  readonly world: World;
  readonly buffer = new SnapshotBuffer();
  readonly predictor = new LocalPredictor();
  /** 駕駛端車輛預測（D-037） */
  readonly vpred: VehiclePredictor;
  readonly interp = makeInterpState();
  readonly cam: Camera = makeCamera();
  readonly shake = new Shake();
  phase: RoomPhase = 'countdown';
  result: RaceResult | null = null;
  votes: number[] = [];
  hud: RaceHud;
  /** 測試用統計 */
  stats = { framesRendered: 0, snapshots: 0 };
  readonly characters = new Map<number, CharacterId>();
  readonly names = new Map<number, string>();
  private conn: NetLike;
  /** 教學關卡的目標清單（只有教學關卡才有） */
  readonly tutorial: TutorialTracker | null;
  private input: Input;
  private stage: Stage;
  private seq = 0;
  private acc = 0;
  private crouch = false;
  private exitArmed = false;
  private pendingExit = false;
  private wasSeated = false;
  private holdTime = 0;
  private seatedAt = 0;
  private crouchBlend = 0;
  private walkPhase = 0;
  private walkAmt = 0;
  private now = 0;
  private spin = [0, 0, 0, 0];
  private frame = makeInputFrame();
  private sendBuf = new Uint8Array(INPUT_BYTES);
  private car: CarRender = { px: 0, py: 0, pz: 0, q: quat(), comp: [0, 0, 0, 0], spin: this.spin, steer: 0, speed: 0 };
  private actors: ActorRender[] = [];
  private controls: Controls | null = null;
  private lastServerTick = 0;
  private pendingClimbs = 0;
  private sentClimb = false;
  private pendingNitro = false;
  private seatPressSec = 0;
  private readonly parts = makeCarParts();
  private readonly droneR: DroneRender = { state: 0, x: 0, y: 0, z: 0, blink: false };
  /** 可由測試關閉（比較預測前後） */
  carPrediction = true;
  /** 車輛來源切換（插值 ↔ 預測）時的平滑偏移 */
  private blendX = 0; private blendY = 0; private blendZ = 0;
  private blendQ = quat();
  private blendQAmt = 0;
  private lastPredicted = false;

  constructor(info: RaceStartInfo, renderer: Renderer, stage: Stage, conn: NetLike, input: Input, detail: number) {
    this.info = info;
    this.tutorial = info.tutorial ? new TutorialTracker() : null;
    this.conn = conn;
    this.input = input;
    this.stage = stage;
    this.world = new World(renderer, info.seed, info.straight, detail);
    this.world.update(0, true);
    stage.world = this.world;
    this.vpred = new VehiclePredictor(this.world.road);
    for (const p of info.players) { this.characters.set(p.id, p.character); this.names.set(p.id, p.name); }
    input.lookYaw = 0;
    input.lookPitch = -0.14;
    this.hud = {
      phase: 'countdown', countdown: RACE.COUNTDOWN_SEC, raceTime: 0, toFinish: RACE.FINISH_DISTANCE, progress: 0, speedKmh: 0, hp: 100,
      seated: false, crouch: false, prompt: null, launch: false, noDriver: false, driverHint: false, rtt: 0, reconnecting: false,
      parts: this.parts, tool: null, grip: false, gripAvail: false, edge: false, tether: null, overboard: [],
      role: info.role ?? 'none', hasImpostor: !!info.hasImpostor, skill: null, skillCd: 0, ropeCut: false,
      drone: { state: 0, timer: 0, hits: 0 }, collapseGap: null,
    };
  }

  get youId(): number {
    return this.info.youId;
  }

  onSnapshot(s: Snapshot, arrival: number): void {
    this.buffer.push(s, arrival);
    this.stats.snapshots++;
    this.lastServerTick = s.tick;
    for (let i = 0; i < s.playerCount; i++) {
      if (s.players[i].id === this.info.youId) {
        this.predictor.reconcile(s.players[i], s.ack);
        const driving = (s.players[i].flags & PF.SEATED) !== 0 && (s.car.flags & CF.DRIVER) !== 0 && s.phase === 2;
        if (driving && this.carPrediction) this.vpred.reconcile(s.car, s.ack, s.car.parts);
        else if (this.vpred.active) this.vpred.stop();
        break;
      }
    }
  }

  onPhase(phase: RoomPhase): void {
    this.phase = phase;
    if (phase === 'race') audio.countdown(true);
  }

  onImpact(damage: number, speed: number): void {
    this.shake.kick(Math.min(1.2, speed / 8));
    audio.impact(Math.min(1, speed / 10));
    vibrate(Math.min(80, 20 + speed * 6));
    void damage;
  }

  /** 看著的零件、工具或修補包（伺服器用同一個 pickTarget 判定） */
  private aimPrompt(m: { x: number; y: number; z: number; crouch: boolean }, me: SnapPlayer | null, myAct: number, myHold: number, myToolIdx: number, hp: number): Prompt {
    const eyeY = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
    const dropped: { index: number; x: number; y: number; z: number }[] = [];
    this.parts.tools.forEach((t, i) => { if (t.holder === HOLDER_DROPPED) dropped.push({ index: i, x: t.x, y: t.y, z: t.z }); });
    const tg = pickTarget(m.x, eyeY, m.z, this.input.lookYaw, this.input.lookPitch, INTERACT.PART_RANGE, dropped);
    if (!tg) return null;
    if (tg.kind === 'tool') {
      const t = this.parts.tools[tg.index];
      const action = myToolIdx === tg.index ? 'return' : (t.holder === HOLDER_RACK || t.holder === HOLDER_DROPPED) ? 'take' : 'busy';
      return { kind: 'tool', tool: TOOL_IDS[tg.index], action };
    }
    if (tg.kind === 'kit') return { kind: 'kit', progress: myAct === ACT.KIT ? myHold : 0, left: this.parts.kits, full: hp >= 99.5 };
    const fault = targetFault(tg, this.parts);
    if (!fault) return null;
    const spec = FAULT_SPEC[fault];
    const ti = TARGETS.indexOf(tg);
    return {
      kind: 'repair', fault, tool: spec.tool,
      ok: spec.tool === null || (myToolIdx >= 0 && TOOL_IDS[myToolIdx] === spec.tool),
      progress: myAct === ACT.REPAIR && me && me.aux === ti ? myHold : 0,
    };
  }

  onNitro(): void {
    this.shake.kick(0.5);
    vibrate(40);
  }

  onFlung(): void {
    this.shake.kick(1.2);
    audio.impact(0.8);
    vibrate([60, 40, 90]);
    this.crouch = false;
    // 面向車子（被拖在車尾後方，車在前方 -Z）
    this.input.lookYaw = 0;
    this.input.lookPitch = 0.05;
  }

  private inputTick(c: Controls): void {
    const f = this.frame;
    const m = this.predictor.motion;
    const seated = m.seated;
    f.seq = ++this.seq;
    let buttons = 0;
    const tethered = this.predictor.tethered;
    if (this.crouch && !seated) buttons |= BTN.CROUCH;
    if (c.interact && !seated) buttons |= BTN.INTERACT;
    if (c.grip && !seated) buttons |= BTN.GRIP;
    if (c.repair && !seated) buttons |= BTN.REPAIR;
    if (c.sabotage && !seated && this.info.role === 'impostor') buttons |= BTN.SABOTAGE;
    if (this.pendingExit && seated) { buttons |= BTN.EXIT_SEAT; this.pendingExit = false; }
    if (this.pendingNitro) { if (seated) buttons |= BTN.NITRO; this.pendingNitro = false; }
    // 爬回：每次按下送一個「按下」tick，中間至少隔一個放開的 tick，伺服器才會算成兩次
    if (this.sentClimb) this.sentClimb = false;
    else if (this.pendingClimbs > 0 && tethered) { buttons |= BTN.CLIMB; this.pendingClimbs--; this.sentClimb = true; }
    if (!tethered) this.pendingClimbs = 0;
    f.buttons = buttons;
    f.moveX = seated ? 0 : c.moveX;
    f.moveY = seated ? 0 : c.moveY;
    f.yaw = this.input.lookYaw;
    f.pitch = this.input.lookPitch;
    f.throttle = seated ? c.throttle : 0;
    f.brake = seated ? c.brake : 0;
    f.steer = seated ? c.steer : 0;
    quantizeInput(f);
    this.predictor.applyLocal(f);
    if (seated) this.vpred.applyLocal(f);
    encodeInput(f, this.sendBuf);
    this.conn.sendBinary(this.sendBuf);
  }

  /** 每個渲染幀呼叫 */
  update(nowMs: number, dt: number, c: Controls): void {
    this.now = nowMs;
    this.controls = c;
    const m = this.predictor.motion;
    const seated = m.seated;
    // 狀態切換：坐上駕駛座時把視角轉回正前方
    if (seated && !this.wasSeated) {
      this.input.lookYaw = 0;
      this.input.lookPitch = -0.08;
      this.exitArmed = !c.interact;
      this.seatedAt = nowMs;
      this.crouch = false;
    }
    this.wasSeated = seated;
    if (seated) {
      if (!c.interact) this.exitArmed = true;
      if (c.interactPressed && this.exitArmed) { this.pendingExit = true; this.exitArmed = false; }
      this.input.lookYaw = clamp(this.input.lookYaw, -2.2, 2.2);
      this.input.lookPitch = clamp(this.input.lookPitch, -0.9, 0.7);
    } else if (c.crouchToggled) {
      this.crouch = !this.crouch;
    }
    if (c.actionPressed) {
      if (this.predictor.tethered) this.pendingClimbs = Math.min(4, this.pendingClimbs + Math.max(1, this.input.actionCount));
      else if (seated) this.pendingNitro = true;
    }
    // 固定 30 Hz 輸入 tick
    this.acc += dt;
    let n = 0;
    // 低幀率裝置一幀內補送多個 tick；落後超過 0.5 秒（例如分頁在背景）才放棄
    while (this.acc >= SIM_DT && n < 15) {
      this.inputTick(c);
      this.acc -= SIM_DT;
      n++;
    }
    if (this.acc > 0.5) this.acc = 0;
    this.predictor.decayCorrection(dt);

    // 插值
    const rt = this.buffer.renderTick(nowMs);
    const ok = this.buffer.sample(rt, this.interp);
    const ic = this.interp.car;
    if (ok) {
      const vp = this.vpred;
      const predicted = vp.active;
      const oldX = this.car.px, oldY = this.car.py, oldZ = this.car.pz;
      const oq = this.car.q;
      const oqx = oq.x, oqy = oq.y, oqz = oq.z, oqw = oq.w;
      let s = ic.s;
      if (predicted) {
        // 駕駛：用本機預測的車（沒有方向盤延遲）
        const a = clamp(this.acc / SIM_DT, 0, 1);
        const p0 = vp.prev, p1 = vp.state;
        this.car.px = p0.px + (p1.px - p0.px) * a + vp.corrX;
        this.car.py = p0.py + (p1.py - p0.py) * a + vp.corrY;
        this.car.pz = p0.pz + (p1.pz - p0.pz) * a + vp.corrZ;
        nlerpQ(this.car.q, p0.qx, p0.qy, p0.qz, p0.qw, p1.qx, p1.qy, p1.qz, p1.qw, a);
        for (let i = 0; i < 4; i++) this.car.comp[i] = p0.comp[i] + (p1.comp[i] - p0.comp[i]) * a;
        this.car.steer = p0.steer + (p1.steer - p0.steer) * a;
        this.car.speed = p0.speed + (p1.speed - p0.speed) * a;
        s = p0.s + (p1.s - p0.s) * a;
      } else {
        this.car.px = ic.px; this.car.py = ic.py; this.car.pz = ic.pz;
        this.car.q.x = ic.qx; this.car.q.y = ic.qy; this.car.q.z = ic.qz; this.car.q.w = ic.qw;
        for (let i = 0; i < 4; i++) this.car.comp[i] = ic.comp[i];
        this.car.steer = ic.steer;
        // 前進速度 = v · 車頭方向
        const fx = -2 * (ic.qx * ic.qz + ic.qw * ic.qy), fz = -(1 - 2 * (ic.qx * ic.qx + ic.qy * ic.qy));
        this.car.speed = ic.vx * fx + ic.vz * fz;
      }
      // 來源切換：記下差距，之後 0.4 秒內平滑消除（畫面不會跳）
      if (predicted !== this.lastPredicted && this.stats.framesRendered > 0) {
        this.blendX += oldX - this.car.px; this.blendY += oldY - this.car.py; this.blendZ += oldZ - this.car.pz;
        if (Math.hypot(this.blendX, this.blendY, this.blendZ) > 15) this.blendX = this.blendY = this.blendZ = 0;
        this.blendQ.x = oqx; this.blendQ.y = oqy; this.blendQ.z = oqz; this.blendQ.w = oqw;
        this.blendQAmt = 1;
      }
      this.lastPredicted = predicted;
      const k = Math.exp(-dt * 7);
      this.blendX *= k; this.blendY *= k; this.blendZ *= k;
      this.car.px += this.blendX; this.car.py += this.blendY; this.car.pz += this.blendZ;
      if (this.blendQAmt > 0.001) {
        this.blendQAmt *= k;
        const q = this.car.q;
        nlerpQ(q, q.x, q.y, q.z, q.w, this.blendQ.x, this.blendQ.y, this.blendQ.z, this.blendQ.w, this.blendQAmt);
      } else this.blendQAmt = 0;
      vp.decayCorrection(dt);
      this.car.parts = this.parts;
      for (let i = 0; i < 4; i++) this.spin[i] = (this.spin[i] + (this.car.speed / WHEEL.radius) * dt) % (Math.PI * 2);
      if (this.phase !== 'results') this.phase = PHASE_FROM_CODE[this.interp.phase] ?? this.phase;
      this.world.update(s);
    }

    // 演員（遠端用插值，本機用預測）
    this.actors.length = 0;
    const alpha = clamp(this.acc / SIM_DT, 0, 1);
    const pm = this.predictor.prev;
    for (let i = 0; i < this.interp.count; i++) {
      const p = this.interp.players[i];
      const isMe = p.id === this.info.youId;
      const ch = this.characters.get(p.id) ?? 'cone';
      if (isMe && this.predictor.ready) {
        this.actors.push({
          id: p.id, character: ch,
          x: pm.x + (m.x - pm.x) * alpha + this.predictor.corrX,
          y: pm.y + (m.y - pm.y) * alpha + this.predictor.corrY,
          z: pm.z + (m.z - pm.z) * alpha + this.predictor.corrZ,
          yaw: this.input.lookYaw, pitch: this.input.lookPitch, crouch: m.crouch, seated: m.seated,
          hold: 0, connected: true, visible: false, tool: p.tool - 1, tethered: (p.flags & PF.TETHERED) !== 0,
        });
      } else {
        this.actors.push({
          id: p.id, character: ch, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
          crouch: (p.flags & PF.CROUCH) !== 0, seated: (p.flags & PF.SEATED) !== 0, hold: p.hold,
          connected: (p.flags & PF.CONNECTED) !== 0, visible: true, tool: p.tool - 1, tethered: (p.flags & PF.TETHERED) !== 0,
        });
      }
    }

    // 零件狀態以最新快照為準（不插值）
    const latest = this.buffer.latest;
    let me: SnapPlayer | null = null;
    const overboard: string[] = [];
    if (latest) {
      copyCarParts(this.parts, latest.car.parts);
      for (let i = 0; i < latest.playerCount; i++) {
        const sp = latest.players[i];
        if (sp.id === this.info.youId) me = sp;
        else if ((sp.flags & PF.TETHERED) && !(sp.flags & PF.ROPE_CUT)) overboard.push(this.names.get(sp.id) ?? '?');
      }
    }
    const myAct = me ? me.act : 0;
    const myHold = me ? me.hold : 0;
    const myToolIdx = me && me.tool > 0 ? me.tool - 1 : -1;

    // 本機互動提示（空駕駛座長按用本機時間；其他長按進度來自伺服器，伺服器才是真正判定者）
    let prompt: Prompt = null;
    const driverPresent = (ic.flags & CF.DRIVER) !== 0;
    if (seated) {
      const req = this.parts.seatReq;
      prompt = { kind: 'exit', request: req ? (this.names.get(req) ?? '?') : null };
    } else if (this.predictor.ready && !this.predictor.tethered) {
      const aimed = this.phase === 'race' ? this.aimPrompt(m, me, myAct, myHold, myToolIdx, ic.hp) : null;
      if (inSeatRange(m, INTERACT.SEAT_RANGE) && !(aimed && aimed.kind === 'repair' && !c.interact)) {
        if (driverPresent) {
          this.holdTime = 0;
          this.seatPressSec = c.interact ? this.seatPressSec + dt : 0;
          prompt = {
            kind: 'seatBusy', progress: myAct === ACT.GRAB ? myHold : 0,
            requested: this.parts.seatReq === this.info.youId,
            cooldown: c.interact && this.seatPressSec > SEAT.TAP_MAX_SEC + 0.2 && myAct !== ACT.GRAB,
          };
        } else {
          if (c.interact) this.holdTime = Math.min(INTERACT.SEAT_HOLD_SEC, this.holdTime + dt);
          else this.holdTime = 0;
          prompt = { kind: 'seat', progress: this.holdTime / INTERACT.SEAT_HOLD_SEC };
        }
      } else {
        this.holdTime = 0;
        if (overboard.length && m.z >= TETHER.RESCUE_MIN_Z && m.layer === 0) {
          prompt = { kind: 'rescue', progress: myAct === ACT.RESCUE ? myHold : 0, name: overboard[0] };
        } else prompt = aimed;
      }
    } else this.holdTime = 0;

    // ── 無人機（車輛本地座標，跟著最新快照平滑移動） ──
    const dr = this.droneR;
    if (latest) {
      const d = latest.drone;
      if (d.state !== dr.state && (dr.state === 0 || d.state === 0)) { dr.x = d.x; dr.y = d.y; dr.z = d.z; }
      const k = Math.min(1, dt * 10);
      dr.x += (d.x - dr.x) * k; dr.y += (d.y - dr.y) * k; dr.z += (d.z - dr.z) * k;
      dr.state = d.state;
      dr.blink = d.state === DRONE_STATE.HOVER && d.timer < 3 && Math.floor(nowMs / 150) % 2 === 0;
      this.hud.drone.state = d.state; this.hud.drone.timer = d.timer; this.hud.drone.hits = d.hits;
      this.hud.collapseGap = latest.collapseGap === 65535 ? null : latest.collapseGap;
      this.hud.skillCd = latest.skillCd;
    }
    this.stage.drone = dr;
    const droneUp = dr.state === DRONE_STATE.HOVER || dr.state === DRONE_STATE.APPROACH;
    if (droneUp && !seated && this.predictor.ready && !this.predictor.tethered && m.y >= CAR.roofY - 0.5) {
      const ey = m.y + PLAYER.EYE_HEIGHT;
      if (Math.hypot(dr.x - m.x, dr.y - ey, dr.z - m.z) <= DRONE.SWAT_RANGE) prompt = { kind: 'swat', hits: this.hud.drone.hits, lookUp: this.input.lookPitch < 0.2 };
    }
    // ── 內鬼技能提示（與伺服器 impostorSkill 相同的優先順序） ──
    let skill: SkillHint = null;
    if (this.info.role === 'impostor' && !seated && this.predictor.ready && !this.predictor.tethered && this.phase === 'race' && latest) {
      const sinceStart = (this.buffer.serverTick(nowMs) - this.info.raceTick) / NET.SIM_HZ;
      const firstCd = Math.max(0, Math.ceil(IMPOSTOR.FIRST_SKILL_SEC - sinceStart));
      const cd = Math.max(latest.skillCd, firstCd);
      const cutCd = Math.max(latest.cutCd, firstCd);
      const victimId = overboardIds(latest, this.info.youId);
      if (victimId && m.z >= TETHER.RESCUE_MIN_Z && m.layer === 0) {
        skill = { kind: 'cut', name: this.names.get(victimId) ?? '?', progress: myAct === ACT.CUT ? myHold : 0, cd: cutCd };
      } else {
        const eyeY = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
        const tg = pickTarget(m.x, eyeY, m.z, this.input.lookYaw, this.input.lookPitch, INTERACT.PART_RANGE, []);
        if (tg && tg.kind !== 'tool' && tg.kind !== 'kit' && !targetFault(tg, this.parts)) {
          skill = { kind: 'sabotage', target: tg.kind, progress: myAct === ACT.SABOTAGE ? myHold : 0, cd };
        } else skill = { kind: 'drone', cd };
      }
    }
    this.hud.skill = skill;
    this.hud.ropeCut = !!me && (me.flags & PF.ROPE_CUT) !== 0;

    // 走路晃動（只給手部，鏡頭預設不晃）
    const local = this.actors.find((a) => a.id === this.info.youId);
    const moving = !seated && (Math.abs(c.moveX) + Math.abs(c.moveY) > 0.1);
    this.walkAmt += ((moving ? 1 : 0) - this.walkAmt) * Math.min(1, dt * 8);
    this.walkPhase += dt * 8.5 * this.walkAmt;
    this.crouchBlend += ((m.crouch && !seated ? 1 : 0) - this.crouchBlend) * Math.min(1, dt / PLAYER.CROUCH_BLEND_SEC * 2.2);

    // 攝影機
    this.shake.update(dt);
    if (local) {
      const eye = seated
        ? { x: DRIVER_SEAT.x, y: CAR.floorY + 1.3, z: DRIVER_SEAT.z + 0.08 }
        : { x: local.x, y: local.y + PLAYER.EYE_HEIGHT + (PLAYER.CROUCH_EYE_HEIGHT - PLAYER.EYE_HEIGHT) * this.crouchBlend, z: local.z };
      firstPerson(this.cam, this.car, this.car.q, eye, this.input.lookYaw, this.input.lookPitch, this.car.speed, this.shake);
    }

    // HUD
    const serverTick = this.buffer.serverTick(nowMs);
    const h = this.hud;
    h.phase = this.phase;
    h.countdown = Math.max(0, (this.info.raceTick - serverTick) / NET.SIM_HZ);
    h.raceTime = Math.max(0, (Math.min(serverTick, this.phase === 'results' ? this.lastServerTick : serverTick) - this.info.raceTick) / NET.SIM_HZ);
    h.toFinish = Math.max(0, RACE.FINISH_DISTANCE - ic.s);
    h.progress = clamp(ic.s / RACE.FINISH_DISTANCE, 0, 1);
    h.speedKmh = Math.abs(this.car.speed) * 3.6;
    h.hp = ic.hp;
    h.seated = seated;
    h.crouch = m.crouch;
    h.prompt = this.phase === 'results' ? null : prompt;
    h.launch = (ic.flags & CF.LAUNCH) !== 0 && this.phase === 'race';
    h.noDriver = this.phase === 'race' && !driverPresent && !h.launch && h.speedKmh > 3;
    h.driverHint = seated && nowMs - this.seatedAt < 6000;
    h.rtt = this.conn.rtt;
    h.reconnecting = this.conn.status === 'reconnecting';
    h.tool = me && me.tool > 0 ? TOOL_IDS[me.tool - 1] : null;
    h.grip = !!me && (me.flags & PF.GRIP) !== 0;
    h.gripAvail = !seated && !this.predictor.tethered && this.predictor.ready && findGrip(m) >= 0;
    h.edge = !!me && (me.flags & PF.EDGE) !== 0;
    h.tether = me && (me.flags & PF.TETHERED) !== 0 ? { progress: me.act === ACT.CLIMB ? me.hold : 0, sec: me.aux / 10 } : null;
    h.overboard = overboard;
    if (this.tutorial && this.predictor.ready && this.phase !== 'countdown') {
      this.tutorial.update({ seated, speedKmh: h.speedKmh, toFinish: h.toFinish, layer: m.layer, x: m.x, z: m.z, crouch: m.crouch });
    }

    if (seated !== undefined) audio.updateDriving(this.car.speed, seated ? c.throttle : (h.launch ? 0.5 : 0), ic.hp, (ic.flags & CF.RAIL) !== 0);
  }

  draw(dt: number): void {
    const local = this.actors.find((a) => a.id === this.info.youId);
    const vm: ViewmodelState | null = local ? {
      visible: true,
      character: local.character,
      walk: this.walkAmt,
      phase: this.walkPhase,
      hold: promptProgress(this.hud.prompt),
      tool: this.hud.tool ? TOOL_IDS.indexOf(this.hud.tool) : -1,
      seated: this.hud.seated,
      steer: this.car.steer,
      crouch: this.crouchBlend,
    } : null;
    this.stage.draw(this.cam, this.car, this.actors, vm, dt);
    this.stats.framesRendered++;
  }

  /** 名牌：遠端玩家頭頂的螢幕座標 */
  nameTags(out: { id: number; x: number; y: number; dist: number; visible: boolean }[], cssW: number, cssH: number): void {
    out.length = 0;
    const r = this.stage.r;
    const pos = { x: 0, y: 0, depth: 0 };
    const q = this.car.q;
    for (const a of this.actors) {
      if (!a.visible) continue;
      const hy = a.y + this.stage.headOffset(a.character) - (a.crouch ? 0.32 : 0) + (a.seated ? 0.1 : 0);
      // 車輛本地 → 世界（相機相對）
      const lx = a.x, ly = hy, lz = a.z;
      const tx = 2 * (q.y * lz - q.z * ly), ty = 2 * (q.z * lx - q.x * lz), tz = 2 * (q.x * ly - q.y * lx);
      const wx = lx + q.w * tx + (q.y * tz - q.z * ty);
      const wy = ly + q.w * ty + (q.z * tx - q.x * tz);
      const wz = lz + q.w * tz + (q.x * ty - q.y * tx);
      const cx = this.car.px + wx - this.cam.x, cy = this.car.py + wy - this.cam.y, cz = this.car.pz + wz - this.cam.z;
      const vis = r.project(cx, cy, cz, cssW, cssH, pos);
      out.push({ id: a.id, x: pos.x, y: pos.y, dist: Math.hypot(cx, cy, cz), visible: vis });
    }
  }

  /** 測試鉤子：本機與遠端玩家的車輛本地座標 */
  debugState() {
    const m = this.predictor.motion;
    return {
      you: this.info.youId,
      phase: this.phase,
      raceTime: this.hud.raceTime,
      local: { x: m.x, y: m.y, z: m.z, layer: m.layer, seated: m.seated, crouch: m.crouch },
      remote: this.actors.filter((a) => a.visible).map((a) => ({ id: a.id, x: a.x, y: a.y, z: a.z, seated: a.seated })),
      car: { x: this.car.px, y: this.car.py, z: this.car.pz, speedKmh: Math.abs(this.car.speed) * 3.6, s: this.interp.car.s, hp: this.interp.car.hp },
      cam: { x: this.cam.x, y: this.cam.y, z: this.cam.z },
      pending: this.predictor.pendingCount,
      corrections: this.predictor.corrections,
      lastError: this.predictor.lastError,
      carPredicted: this.vpred.active,
      carPending: this.vpred.pendingCount,
      carError: this.vpred.lastError,
      carCorrections: this.vpred.corrections,
      snapshots: this.stats.snapshots,
      bufferSize: this.buffer.size,
      delayMs: (this.buffer.delayTicks / NET.SIM_HZ) * 1000,
      jitterMs: this.buffer.jitterMs,
      parts: this.parts,
      lastInput: { moveX: this.frame.moveX, moveY: this.frame.moveY, buttons: this.frame.buttons, seq: this.frame.seq },
      prompt: this.hud.prompt,
      tether: this.hud.tether,
      role: this.info.role,
      skill: this.hud.skill,
      drone: this.hud.drone,
      collapseGap: this.hud.collapseGap,
    };
  }

  dispose(): void {
    this.world.dispose();
    if (this.stage.world === this.world) this.stage.world = null;
  }
}

/** 被甩飛、繩子還沒斷的其他玩家 id（0 = 沒有） */
function overboardIds(s: Snapshot, youId: number): number {
  for (let i = 0; i < s.playerCount; i++) {
    const p = s.players[i];
    if (p.id !== youId && (p.flags & PF.TETHERED) && !(p.flags & PF.ROPE_CUT)) return p.id;
  }
  return 0;
}

function nlerpQ(out: { x: number; y: number; z: number; w: number }, ax: number, ay: number, az: number, aw: number, bx: number, by: number, bz: number, bw: number, t: number): void {
  const sg = ax * bx + ay * by + az * bz + aw * bw < 0 ? -1 : 1;
  const x = ax + (bx * sg - ax) * t, y = ay + (by * sg - ay) * t, z = az + (bz * sg - az) * t, w = aw + (bw * sg - aw) * t;
  const l = Math.hypot(x, y, z, w) || 1;
  out.x = x / l; out.y = y / l; out.z = z / l; out.w = w / l;
}

function promptProgress(p: Prompt): number {
  if (!p) return 0;
  switch (p.kind) {
    case 'seat': case 'seatBusy': case 'kit': case 'repair': case 'rescue': return p.progress;
    case 'swat': return p.hits / DRONE.SWAT_HITS;
    default: return 0;
  }
}
