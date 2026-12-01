/**
 * 一個房間：大廳狀態 → 倒數 → 比賽 → 結算。伺服器權威，與傳輸層無關（測試可直接驅動）。
 */
import { ROSTER, NET, RACE, INTERACT, SIM_DT, LOBBY, TUTORIAL } from '../shared/config.ts';
import { generateRoad } from '../shared/road.ts';
import type { Road } from '../shared/road.ts';
import { createVehicle, stepVehicle } from '../shared/vehicle.ts';
import type { VehicleState, VehicleControl, VehicleEvents } from '../shared/vehicle.ts';
import {
  makePlayerMotion, stepPlayerMotion, separatePlayers, placeInSeat, leaveSeat, inSeatRange, quantizeMotion,
} from '../shared/player.ts';
import type { PlayerMotion } from '../shared/player.ts';
import {
  CHARACTER_IDS, BTN, PF, CF, PHASE_CODE, makeInputFrame, makeSnapshot, encodeSnapshot, snapCarFromVehicle, snapshotSize,
} from '../shared/protocol.ts';
import type {
  CharacterId, RoomPhase, RoomView, ServerMessage, InputFrame, RaceResult, ResultReason, ErrorCode, Snapshot,
} from '../shared/protocol.ts';
import { sanitizeName } from '../shared/roomCode.ts';

export interface ClientLink {
  sendJson(msg: ServerMessage): void;
  sendBinary(data: Uint8Array): void;
  bufferedAmount(): number;
  close(code?: number, reason?: string): void;
}

export interface SessionRef {
  token: string;
  name: string;
  link: ClientLink | null;
  rtt: number;
}

export interface RoomPlayer {
  id: number;
  session: SessionRef;
  name: string;
  character: CharacterId;
  ready: boolean;
  joinOrder: number;
  connected: boolean;
  disconnectedAt: number;
  // ── 比賽中 ──
  motion: PlayerMotion;
  queue: InputFrame[];
  lastSeq: number;
  ackSeq: number;
  lastInput: InputFrame;
  holdTicks: number;
  driveTicks: number;
  againVote: boolean;
  badInputs: number;
}

export interface RoomOptions {
  code: string;
  dev: boolean;
  straightRoad: boolean;
  /** 教學關卡：1 人、自動開始、不能被加入 */
  tutorial?: boolean;
  now: () => number;
  randomSeed: () => number;
  log: (msg: string) => void;
  onMatchEnd?: (record: MatchRecord) => void;
}

export interface MatchRecord {
  code: string;
  seed: number;
  straight: boolean;
  tutorial: boolean;
  startedAt: string;
  result: RaceResult;
  hpCurve: number[];
  inputRejected: number;
}

const SEAT_HOLD_TICKS = Math.round(INTERACT.SEAT_HOLD_SEC * NET.SIM_HZ);
const SNAPSHOT_BUFFER = new Uint8Array(snapshotSize(8) + 16);
const MAX_BUFFERED = 64 * 1024;

export class Room {
  readonly code: string;
  readonly dev: boolean;
  readonly straightRoad: boolean;
  readonly tutorial: boolean;
  /** 開局人數：正式比賽 3 人，教學 1 人 */
  readonly capacity: number;
  phase: RoomPhase = 'lobby';
  players: RoomPlayer[] = [];
  hostId = 0;
  tick = 0;
  lastActivity: number;
  closed = false;

  road: Road | null = null;
  seed = 0;
  vehicle: VehicleState | null = null;
  countdownTick = 0;
  raceTick = 0;
  resultsTick = 0;
  driverId = 0;
  everDriven = false;
  result: RaceResult | null = null;
  impacts = 0;
  hpCurve: number[] = [];
  inputRejected = 0;
  startedAt = '';

  private nextPlayerId = 1;
  private joinCounter = 0;
  private readonly opts: RoomOptions;
  private readonly snap: Snapshot = makeSnapshot();
  private readonly events: VehicleEvents = { impacts: [] };
  private readonly control: VehicleControl = { mode: 'parked', throttle: 0, brake: 0, steer: 0 };

  constructor(opts: RoomOptions) {
    this.opts = opts;
    this.code = opts.code;
    this.dev = opts.dev;
    this.straightRoad = opts.straightRoad;
    this.tutorial = !!opts.tutorial;
    this.capacity = this.tutorial ? 1 : ROSTER.total;
    this.lastActivity = opts.now();
  }

  // ───────────────────────────── 大廳 ─────────────────────────────

  get isFull(): boolean {
    return this.players.length >= this.capacity;
  }

  findBySession(token: string): RoomPlayer | undefined {
    return this.players.find((p) => p.session.token === token);
  }

  addPlayer(session: SessionRef): RoomPlayer | ErrorCode {
    if (this.phase !== 'lobby') return 'ROOM_IN_PROGRESS';
    if (this.isFull) return 'ROOM_FULL';
    const used = new Set(this.players.map((p) => p.character));
    const character = CHARACTER_IDS.find((c) => !used.has(c)) ?? 'cone';
    const p: RoomPlayer = {
      id: this.nextPlayerId++,
      session,
      name: session.name,
      character,
      ready: false,
      joinOrder: this.joinCounter++,
      connected: true,
      disconnectedAt: 0,
      motion: makePlayerMotion(this.players.length),
      queue: [],
      lastSeq: 0,
      ackSeq: 0,
      lastInput: makeInputFrame(),
      holdTicks: 0,
      driveTicks: 0,
      againVote: false,
      badInputs: 0,
    };
    if (this.nextPlayerId > 250) this.nextPlayerId = 1;
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.touch();
    this.broadcastRoom();
    return p;
  }

  removePlayer(id: number, reason: 'kicked' | 'left' | 'closed'): void {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const [p] = this.players.splice(idx, 1);
    if (this.driverId === id) this.driverId = 0;
    p.session.link?.sendJson({ t: 'left', reason });
    if (this.hostId === id) {
      // 房主轉移給下一位（依加入順序，優先在線玩家）
      const next = [...this.players].sort((a, b) => Number(b.connected) - Number(a.connected) || a.joinOrder - b.joinOrder)[0];
      this.hostId = next ? next.id : 0;
      if (next) this.opts.log(`room ${this.code}: host -> ${next.name}`);
    }
    if (this.players.length === 0) {
      this.closed = true;
      return;
    }
    if (this.phase !== 'lobby' && this.players.every((pp) => !pp.connected)) {
      // 比賽中所有人都離開
      this.endRace('abandoned');
    }
    this.touch();
    this.broadcastRoom();
  }

  setReady(p: RoomPlayer, ready: boolean): void {
    if (this.phase !== 'lobby') return;
    p.ready = !!ready;
    this.touch();
    this.broadcastRoom();
  }

  setCharacter(p: RoomPlayer, c: CharacterId): ErrorCode | null {
    if (this.phase !== 'lobby') return 'ROOM_IN_PROGRESS';
    if (!CHARACTER_IDS.includes(c)) return 'BAD_REQUEST';
    if (this.players.some((o) => o !== p && o.character === c)) return 'CHARACTER_TAKEN';
    p.character = c;
    this.touch();
    this.broadcastRoom();
    return null;
  }

  setName(p: RoomPlayer, name: string): ErrorCode | null {
    const n = sanitizeName(name);
    if (!n) return 'NAME_INVALID';
    p.name = n;
    p.session.name = n;
    this.touch();
    this.broadcastRoom();
    return null;
  }

  kick(by: RoomPlayer, targetId: number): ErrorCode | null {
    if (by.id !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'lobby') return 'ROOM_IN_PROGRESS';
    if (targetId === by.id || !this.players.some((p) => p.id === targetId)) return 'BAD_REQUEST';
    this.removePlayer(targetId, 'kicked');
    return null;
  }

  canStart(): boolean {
    return this.phase === 'lobby' && this.players.length === this.capacity && this.players.every((p) => p.ready && p.connected);
  }

  start(by: RoomPlayer): ErrorCode | null {
    if (by.id !== this.hostId) return 'NOT_HOST';
    if (this.phase !== 'lobby') return 'ROOM_IN_PROGRESS';
    if (!this.canStart()) return 'NOT_READY';
    this.startRace();
    return null;
  }

  /** 教學關卡：唯一的玩家加入後直接開始（不需要準備） */
  autoStart(): void {
    if (this.tutorial && this.phase === 'lobby' && this.players.length === 1) this.startRace();
  }

  onDisconnect(p: RoomPlayer): void {
    p.connected = false;
    p.disconnectedAt = this.opts.now();
    p.queue.length = 0;
    p.holdTicks = 0;
    // 斷線的駕駛離開座位，讓其他人能接手（D-020）
    if (this.driverId === p.id && this.phase !== 'lobby') {
      leaveSeat(p.motion);
      this.driverId = 0;
      this.broadcast({ t: 'evt', e: 'seat', id: p.id, seated: false });
    }
    p.motion.crouch = true; // 「停在原地並自動抓握」：先以蹲低表示
    this.opts.log(`room ${this.code}: ${p.name} disconnected`);
    this.broadcastRoom();
  }

  onReconnect(p: RoomPlayer, link: ClientLink): void {
    p.session.link = link;
    p.connected = true;
    p.disconnectedAt = 0;
    p.queue.length = 0;
    p.lastSeq = 0;
    p.ackSeq = 0;
    this.opts.log(`room ${this.code}: ${p.name} reconnected`);
    this.sendRoomTo(p);
    if (this.phase !== 'lobby' && this.road) {
      link.sendJson({ t: 'start', info: this.startInfo(p) });
      link.sendJson({ t: 'phase', phase: this.phase, tick: this.tick });
      if (this.phase === 'results' && this.result) link.sendJson({ t: 'results', result: this.result, votes: this.voteIds() });
    }
    this.broadcastRoom();
  }

  /** 大廳以外的指令：再來一局、回到大廳 */
  voteAgain(p: RoomPlayer): void {
    if (this.phase !== 'results') return;
    p.againVote = true;
    const connected = this.players.filter((pp) => pp.connected);
    if (connected.length === this.capacity && connected.every((pp) => pp.againVote)) {
      this.startRace();
      return;
    }
    this.broadcast({ t: 'votes', votes: this.voteIds() });
  }

  backToLobby(): void {
    if (this.phase !== 'results' || this.tutorial) return;
    this.returnToLobby();
  }

  // ───────────────────────────── 比賽 ─────────────────────────────

  private startInfo(p: RoomPlayer) {
    return {
      seed: this.seed,
      straight: this.straightRoad,
      tutorial: this.tutorial,
      timeLimitSec: this.timeLimitSec,
      youId: p.id,
      players: this.players.map((pp) => ({ id: pp.id, name: pp.name, character: pp.character })),
      countdownTick: this.countdownTick,
      raceTick: this.raceTick,
    };
  }

  get timeLimitSec(): number {
    return this.tutorial ? TUTORIAL.TIME_LIMIT_SEC : RACE.TIME_LIMIT_SEC;
  }

  private startRace(): void {
    this.seed = this.opts.randomSeed() >>> 0;
    this.road = generateRoad(this.seed, { straight: this.straightRoad });
    this.vehicle = createVehicle(this.road, 0);
    this.phase = 'countdown';
    this.countdownTick = this.tick;
    this.raceTick = this.tick + Math.round(RACE.COUNTDOWN_SEC * NET.SIM_HZ);
    this.driverId = 0;
    this.everDriven = false;
    this.result = null;
    this.impacts = 0;
    this.hpCurve = [];
    this.inputRejected = 0;
    this.startedAt = new Date(this.opts.now()).toISOString();
    this.players.forEach((p, i) => {
      p.motion = makePlayerMotion(i);
      p.queue.length = 0;
      p.lastSeq = 0;
      p.ackSeq = 0;
      p.lastInput = makeInputFrame();
      p.holdTicks = 0;
      p.driveTicks = 0;
      p.againVote = false;
      p.ready = false;
    });
    this.opts.log(`room ${this.code}: race start seed=${this.seed} straight=${this.straightRoad}${this.tutorial ? ' tutorial' : ''}`);
    for (const p of this.players) p.session.link?.sendJson({ t: 'start', info: this.startInfo(p) });
    this.broadcastRoom();
  }

  private endRace(reason: ResultReason): void {
    if (this.phase === 'results' || this.phase === 'lobby') return;
    const v = this.vehicle!;
    const raceTicks = Math.max(0, this.tick - this.raceTick);
    this.phase = 'results';
    this.resultsTick = this.tick;
    this.driverId = 0;
    this.result = {
      reason,
      distance: Math.max(0, Math.min(RACE.FINISH_DISTANCE, v.s)),
      timeSec: raceTicks / NET.SIM_HZ,
      hp: v.hp,
      impacts: this.impacts,
      players: this.players.map((p) => ({ id: p.id, name: p.name, character: p.character, driveSec: p.driveTicks / NET.SIM_HZ })),
    };
    for (const p of this.players) { p.againVote = false; if (p.motion.seated) leaveSeat(p.motion); }
    this.opts.log(`room ${this.code}: race end ${reason} ${this.result.distance.toFixed(0)}m ${this.result.timeSec.toFixed(1)}s`);
    this.broadcast({ t: 'results', result: this.result, votes: [] });
    this.broadcastRoom();
    this.opts.onMatchEnd?.({
      code: this.code,
      seed: this.seed,
      straight: this.straightRoad,
      tutorial: this.tutorial,
      startedAt: this.startedAt,
      result: this.result,
      hpCurve: this.hpCurve,
      inputRejected: this.inputRejected,
    });
  }

  private returnToLobby(): void {
    this.phase = 'lobby';
    this.road = null;
    this.vehicle = null;
    this.driverId = 0;
    for (const p of this.players) { p.ready = false; p.againVote = false; }
    // 結算期間斷線且已逾時的玩家在此移除
    this.touch();
    this.broadcastRoom();
  }

  private voteIds(): number[] {
    return this.players.filter((p) => p.againVote).map((p) => p.id);
  }

  /** 收到一筆已解碼的輸入。回傳 false 表示被拒絕（重複、過期或佇列已滿） */
  pushInput(p: RoomPlayer, f: InputFrame): boolean {
    if (this.phase === 'lobby') return false;
    if (f.seq <= p.lastSeq) { this.reject(p, 'stale/duplicate seq'); return false; }
    if (f.seq > p.lastSeq + 600) { this.reject(p, 'seq jump'); return false; }
    // 數值合理性（解碼器已限制範圍，這裡再檢查 NaN）
    if (!Number.isFinite(f.yaw) || !Number.isFinite(f.pitch)) { this.reject(p, 'nan'); return false; }
    p.lastSeq = f.seq;
    if (p.queue.length >= NET.MAX_INPUT_QUEUE) {
      p.queue.shift();
      this.reject(p, 'queue overflow');
    }
    p.queue.push({ ...f });
    return true;
  }

  private reject(p: RoomPlayer, why: string): void {
    p.badInputs++;
    this.inputRejected++;
    if (p.badInputs <= 5 || p.badInputs % 100 === 0) this.opts.log(`room ${this.code}: input rejected from ${p.name}: ${why} (#${p.badInputs})`);
  }

  private applyInput(p: RoomPlayer, f: InputFrame): void {
    const m = p.motion;
    // 駕駛座：長按互動
    const wantsInteract = (f.buttons & BTN.INTERACT) !== 0;
    if (!m.seated) {
      if (wantsInteract && this.driverId === 0 && inSeatRange(m, INTERACT.SEAT_RANGE)) {
        p.holdTicks++;
        if (p.holdTicks >= SEAT_HOLD_TICKS) {
          placeInSeat(m);
          this.driverId = p.id;
          this.everDriven = true;
          p.holdTicks = 0;
          this.broadcast({ t: 'evt', e: 'seat', id: p.id, seated: true });
        }
      } else {
        p.holdTicks = 0;
      }
    } else if ((f.buttons & BTN.EXIT_SEAT) !== 0) {
      leaveSeat(m);
      if (this.driverId === p.id) this.driverId = 0;
      this.broadcast({ t: 'evt', e: 'seat', id: p.id, seated: false });
    }
    stepPlayerMotion(m, { moveX: f.moveX, moveY: f.moveY, yaw: f.yaw, pitch: f.pitch, crouch: (f.buttons & BTN.CROUCH) !== 0 }, SIM_DT);
    quantizeMotion(m);
    p.lastInput = f;
    p.ackSeq = f.seq;
  }

  private processInputs(): void {
    for (const p of this.players) {
      if (!p.connected) continue;
      const n = p.queue.length > NET.INPUT_CATCHUP_THRESHOLD ? 2 : 1;
      for (let k = 0; k < n && p.queue.length > 0; k++) this.applyInput(p, p.queue.shift()!);
    }
    separatePlayers(this.players.map((p) => p.motion));
    for (const p of this.players) quantizeMotion(p.motion);
  }

  private stepCar(): void {
    const v = this.vehicle!;
    const road = this.road!;
    const ctl = this.control;
    const driver = this.driverId ? this.players.find((p) => p.id === this.driverId) : undefined;
    if (this.phase === 'countdown') {
      ctl.mode = 'parked'; ctl.throttle = 0; ctl.brake = 1; ctl.steer = 0;
    } else if (driver && driver.connected) {
      ctl.mode = 'driver';
      ctl.throttle = driver.lastInput.throttle;
      ctl.brake = driver.lastInput.brake;
      ctl.steer = driver.lastInput.steer;
      driver.driveTicks++;
    } else if (!this.everDriven && this.phase === 'race') {
      ctl.mode = 'launch'; ctl.throttle = 0; ctl.brake = 0; ctl.steer = 0;
    } else {
      ctl.mode = 'coast'; ctl.throttle = 0; ctl.brake = 0; ctl.steer = 0;
    }
    this.events.impacts.length = 0;
    stepVehicle(v, ctl, road, SIM_DT, this.phase === 'race' ? this.events : null);
    for (const imp of this.events.impacts) {
      this.impacts++;
      this.broadcast({ t: 'evt', e: 'impact', side: imp.side, speed: Math.round(imp.speed * 10) / 10, damage: imp.damage });
    }
  }

  /** 依 D-015：先判定 HP，再判定終點，最後判定時間上限 */
  private checkEnd(): void {
    const v = this.vehicle!;
    if (v.hp <= 0) { this.endRace('destroyed'); return; }
    if (v.s >= RACE.FINISH_DISTANCE) { this.endRace('finish'); return; }
    if (this.tick - this.raceTick >= this.timeLimitSec * NET.SIM_HZ) { this.endRace('timeout'); return; }
  }

  tickOnce(): void {
    this.tick++;
    const now = this.opts.now();
    // 斷線逾時
    for (const p of [...this.players]) {
      if (!p.connected && now - p.disconnectedAt > NET.RECONNECT_GRACE_SEC * 1000) {
        this.opts.log(`room ${this.code}: ${p.name} reconnect timeout`);
        this.removePlayer(p.id, 'left');
      }
    }
    if (this.closed) return;
    if (this.phase === 'lobby') {
      if (now - this.lastActivity > LOBBY.IDLE_CLOSE_MIN * 60 * 1000) this.close('idle');
      else if (this.tick % (NET.SIM_HZ * 2) === 0) this.broadcastRoom();
      return;
    }
    this.processInputs();
    this.stepCar();
    if (this.phase === 'countdown' && this.tick >= this.raceTick) {
      this.phase = 'race';
      this.broadcast({ t: 'phase', phase: 'race', tick: this.tick });
    } else if (this.phase === 'race') {
      if ((this.tick - this.raceTick) % NET.SIM_HZ === 0) this.hpCurve.push(this.vehicle!.hp);
      this.checkEnd();
    } else if (this.phase === 'results') {
      // 教學關卡停在結算，由玩家選擇再來一次或離開
      if (!this.tutorial && this.tick - this.resultsTick >= RACE.RESULTS_SEC * NET.SIM_HZ) this.returnToLobby();
    }
    // 20 Hz 快照：每 3 個 tick 送 2 次
    if (this.road && this.tick % 3 !== 2) this.sendSnapshots();
    if (this.tick % (NET.SIM_HZ * 2) === 0) this.broadcastRoom();
  }

  private sendSnapshots(): void {
    const v = this.vehicle;
    if (!v) return;
    const s = this.snap;
    s.tick = this.tick;
    s.phase = PHASE_CODE[this.phase];
    let cf = 0;
    if (v.railContact !== 0) cf |= CF.RAIL;
    if (this.driverId) cf |= CF.DRIVER;
    if (this.control.mode === 'launch') cf |= CF.LAUNCH;
    if (this.control.mode === 'parked') cf |= CF.PARKED;
    snapCarFromVehicle(s.car, v, cf);
    s.playerCount = this.players.length;
    this.players.forEach((p, i) => {
      const sp = s.players[i];
      const m = p.motion;
      sp.id = p.id;
      sp.flags = (p.connected ? PF.CONNECTED : 0) | (m.crouch ? PF.CROUCH : 0) | (m.seated ? PF.SEATED : 0) | (p.holdTicks > 0 ? PF.INTERACTING : 0);
      sp.layer = m.layer;
      sp.x = m.x; sp.y = m.y; sp.z = m.z;
      sp.yaw = m.yaw; sp.pitch = m.pitch;
      sp.hold = Math.min(1, p.holdTicks / SEAT_HOLD_TICKS);
    });
    for (const p of this.players) {
      const link = p.session.link;
      if (!p.connected || !link) continue;
      if (link.bufferedAmount() > MAX_BUFFERED) continue; // 客戶端塞車時跳過，不要無限排隊
      s.ack = p.ackSeq;
      const n = encodeSnapshot(s, SNAPSHOT_BUFFER);
      link.sendBinary(SNAPSHOT_BUFFER.subarray(0, n));
    }
  }

  // ───────────────────────────── 傳送 ─────────────────────────────

  view(): RoomView {
    return {
      code: this.code,
      phase: this.phase,
      hostId: this.hostId,
      maxPlayers: this.capacity,
      dev: this.dev,
      tutorial: this.tutorial,
      players: [...this.players].sort((a, b) => a.joinOrder - b.joinOrder).map((p) => ({
        id: p.id,
        name: p.name,
        character: p.character,
        ready: p.ready,
        host: p.id === this.hostId,
        ping: Math.round(p.session.rtt),
        connected: p.connected,
      })),
    };
  }

  private sendRoomTo(p: RoomPlayer): void {
    p.session.link?.sendJson({ t: 'room', room: this.view(), youId: p.id });
  }

  broadcastRoom(): void {
    const view = this.view();
    for (const p of this.players) p.session.link?.sendJson({ t: 'room', room: view, youId: p.id });
  }

  broadcast(msg: ServerMessage): void {
    for (const p of this.players) if (p.connected) p.session.link?.sendJson(msg);
  }

  close(reason: 'idle' | 'shutdown'): void {
    this.opts.log(`room ${this.code}: closed (${reason})`);
    for (const p of this.players) p.session.link?.sendJson({ t: 'left', reason: 'closed' });
    this.players = [];
    this.closed = true;
  }

  touch(): void {
    this.lastActivity = this.opts.now();
  }
}
