/**
 * 一場比賽的客戶端狀態：30 Hz 輸入 tick（預測＋送出）、快照插值、攝影機、HUD 資料。
 */
import type { RaceStartInfo, Snapshot, RoomPhase, CharacterId, RaceResult } from '../../shared/protocol.ts';
import { BTN, PF, CF, PHASE_FROM_CODE, makeInputFrame, encodeInput, quantizeInput, INPUT_BYTES } from '../../shared/protocol.ts';
import { SIM_DT, PLAYER, INTERACT, RACE, NET } from '../../shared/config.ts';
import { DRIVER_SEAT, CAR } from '../../shared/carLayout.ts';
import { inSeatRange } from '../../shared/player.ts';
import { quat, clamp } from '../../shared/math.ts';
import { SnapshotBuffer, makeInterpState } from '../net/interp.ts';
import { LocalPredictor } from '../net/prediction.ts';
import type { NetLike } from '../net/types.ts';
import { TutorialTracker } from './tutorial.ts';
import type { Renderer, Camera } from '../render/gl.ts';
import { World } from '../scene/world.ts';
import type { Stage, CarRender, ActorRender, ViewmodelState } from './stage.ts';
import type { Input, Controls } from './input.ts';
import { firstPerson, makeCamera, Shake } from './camera.ts';
import { audio, vibrate } from '../core/audio.ts';
import { WHEEL } from '../../shared/carLayout.ts';

export type Prompt = { kind: 'seat'; progress: number } | { kind: 'seatTaken' } | { kind: 'exit' } | null;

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
}

export class RaceSession {
  readonly info: RaceStartInfo;
  readonly world: World;
  readonly buffer = new SnapshotBuffer();
  readonly predictor = new LocalPredictor();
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

  constructor(info: RaceStartInfo, renderer: Renderer, stage: Stage, conn: NetLike, input: Input, detail: number) {
    this.info = info;
    this.tutorial = info.tutorial ? new TutorialTracker() : null;
    this.conn = conn;
    this.input = input;
    this.stage = stage;
    this.world = new World(renderer, info.seed, info.straight, detail);
    this.world.update(0, true);
    stage.world = this.world;
    for (const p of info.players) { this.characters.set(p.id, p.character); this.names.set(p.id, p.name); }
    input.lookYaw = 0;
    input.lookPitch = -0.14;
    this.hud = {
      phase: 'countdown', countdown: RACE.COUNTDOWN_SEC, raceTime: 0, toFinish: RACE.FINISH_DISTANCE, progress: 0, speedKmh: 0, hp: 100,
      seated: false, crouch: false, prompt: null, launch: false, noDriver: false, driverHint: false, rtt: 0, reconnecting: false,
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

  private inputTick(c: Controls): void {
    const f = this.frame;
    const m = this.predictor.motion;
    const seated = m.seated;
    f.seq = ++this.seq;
    let buttons = 0;
    if (this.crouch && !seated) buttons |= BTN.CROUCH;
    if (c.interact && !seated) buttons |= BTN.INTERACT;
    if (this.pendingExit && seated) { buttons |= BTN.EXIT_SEAT; this.pendingExit = false; }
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
      this.car.px = ic.px; this.car.py = ic.py; this.car.pz = ic.pz;
      this.car.q.x = ic.qx; this.car.q.y = ic.qy; this.car.q.z = ic.qz; this.car.q.w = ic.qw;
      for (let i = 0; i < 4; i++) this.car.comp[i] = ic.comp[i];
      this.car.steer = ic.steer;
      // 前進速度 = v · 車頭方向
      const fx = -2 * (ic.qx * ic.qz + ic.qw * ic.qy), fz = -(1 - 2 * (ic.qx * ic.qx + ic.qy * ic.qy));
      this.car.speed = ic.vx * fx + ic.vz * fz;
      for (let i = 0; i < 4; i++) this.spin[i] = (this.spin[i] + (this.car.speed / WHEEL.radius) * dt) % (Math.PI * 2);
      if (this.phase !== 'results') this.phase = PHASE_FROM_CODE[this.interp.phase] ?? this.phase;
      this.world.update(ic.s);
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
          hold: 0, connected: true, visible: false,
        });
      } else {
        this.actors.push({
          id: p.id, character: ch, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
          crouch: (p.flags & PF.CROUCH) !== 0, seated: (p.flags & PF.SEATED) !== 0, hold: p.hold,
          connected: (p.flags & PF.CONNECTED) !== 0, visible: true,
        });
      }
    }

    // 本機互動提示（長按進度用本機時間，伺服器才是真正判定者）
    let prompt: Prompt = null;
    const driverPresent = (ic.flags & CF.DRIVER) !== 0;
    if (seated) prompt = { kind: 'exit' };
    else if (this.predictor.ready && inSeatRange(m, INTERACT.SEAT_RANGE)) {
      if (driverPresent) prompt = { kind: 'seatTaken' };
      else {
        if (c.interact) this.holdTime = Math.min(INTERACT.SEAT_HOLD_SEC, this.holdTime + dt);
        else this.holdTime = 0;
        prompt = { kind: 'seat', progress: this.holdTime / INTERACT.SEAT_HOLD_SEC };
      }
    } else this.holdTime = 0;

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
      hold: this.hud.prompt?.kind === 'seat' ? this.hud.prompt.progress : 0,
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
      local: { x: m.x, y: m.y, z: m.z, layer: m.layer, seated: m.seated, crouch: m.crouch },
      remote: this.actors.filter((a) => a.visible).map((a) => ({ id: a.id, x: a.x, y: a.y, z: a.z, seated: a.seated })),
      car: { x: this.car.px, y: this.car.py, z: this.car.pz, speedKmh: Math.abs(this.car.speed) * 3.6, s: this.interp.car.s, hp: this.interp.car.hp },
      cam: { x: this.cam.x, y: this.cam.y, z: this.cam.z },
      pending: this.predictor.pendingCount,
      corrections: this.predictor.corrections,
      lastError: this.predictor.lastError,
      snapshots: this.stats.snapshots,
      bufferSize: this.buffer.size,
      delayMs: (this.buffer.delayTicks / NET.SIM_HZ) * 1000,
      jitterMs: this.buffer.jitterMs,
    };
  }

  dispose(): void {
    this.world.dispose();
    if (this.stage.world === this.world) this.stage.world = null;
  }
}
