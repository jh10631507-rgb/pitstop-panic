/**
 * 一個房間：大廳狀態 → 倒數 → 比賽 → 結算。伺服器權威，與傳輸層無關（測試可直接驅動）。
 */
import { ROSTER, NET, RACE, INTERACT, SIM_DT, LOBBY, TUTORIAL, INERTIA, TETHER, SEAT, PLAYER, IMPOSTOR, VOTE } from '../shared/config.ts';
import { makeDirector, resetDirector, tickDirector, spawnDrone, trySwat, collapseGap } from './director.ts';
import type { Director } from './director.ts';
import { makeBrain, tickBots, botsPost, botsOnCut } from './bots.ts';
import type { BotBrain } from './bots.ts';
import { BOT } from '../shared/config.ts';
import { PAINTS, DEFAULT_PAINT } from '../shared/cosmetics.ts';
import { createRng } from '../shared/rng.ts';
import {
  makeCarParts, pickTarget, targetFault, FAULT_SPEC, TARGETS, TOOL_IDS, HOLDER_RACK, HOLDER_DROPPED, KITS, vehicleMods, toolCode,
} from '../shared/parts.ts';
import type { CarParts, FaultId, Target } from '../shared/parts.ts';
import { startFault, resetCarParts, tickCarSystems, onImpactFaults, fixFault, tryNitro, makeFaultTimers } from './carSystems.ts';
import type { FaultTimers } from './carSystems.ts';
import { TETHER_HITCH, RETURN_POINT, RESPAWN_POINT } from '../shared/carLayout.ts';
import { generateRoad } from '../shared/road.ts';
import type { Road } from '../shared/road.ts';
import { createVehicle, stepVehicle, makeVehicleMods } from '../shared/vehicle.ts';
import type { VehicleState, VehicleControl, VehicleEvents } from '../shared/vehicle.ts';
import {
  makePlayerMotion, stepPlayerMotion, separatePlayers, placeInSeat, leaveSeat, inSeatRange, quantizeMotion,
  findGrip, applyInertia, makeInertiaResult, placeOnCar,
} from '../shared/player.ts';
import type { PlayerMotion } from '../shared/player.ts';
import {
  CHARACTER_IDS, BTN, PF, CF, ACT, PHASE_CODE, makeInputFrame, makeSnapshot, encodeSnapshot, snapCarFromVehicle, snapshotSize,
} from '../shared/protocol.ts';
import type {
  CharacterId, RoomPhase, RoomView, ServerMessage, InputFrame, RaceResult, ResultReason, ErrorCode, Snapshot, Role, Winner, VoteTally,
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
  // ── Phase 2 ──
  prevButtons: number;
  grip: boolean;
  edgeTicks: number;
  tethered: boolean;
  tetherTicks: number;
  climb: number;
  climbAt: number;
  /** 目前長按動作（ACT）與進度 0..1、附加資料 */
  act: number;
  actProg: number;
  actAux: number;
  /** 駕駛座有人時按住互動鍵的 tick 數（短按＝請求讓位，長按＝強行搶奪） */
  seatPressTicks: number;
  grabCooldownUntil: number;
  rescueTicks: number;
  kitTicks: number;
  /** 手上的工具：TOOL_IDS 索引，-1 = 沒有 */
  tool: number;
  /** 車庫選的車漆（Phase 5） */
  paint: string;
  /** AI 隊友（D-044）；真人是 undefined */
  brain?: BotBrain;
  // ── Phase 3 ──
  role: Role;
  /** 安全繩被剪斷（不能爬回、不能被救，只能等重生） */
  ropeCut: boolean;
  cutTicks: number;
  sabTicks: number;
  sabTarget: number;
  skillReadyAt: number;
  cutReadyAt: number;
  voteCalls: number;
  fixes: number;
  rescues: number;
}

function phase2Fields() {
  return {
    prevButtons: 0, grip: false, edgeTicks: 0, tethered: false, tetherTicks: 0, climb: 0, climbAt: 0,
    act: 0, actProg: 0, actAux: 0, seatPressTicks: 0, grabCooldownUntil: 0, rescueTicks: 0, kitTicks: 0, tool: -1,
    paint: DEFAULT_PAINT, role: 'none' as Role, ropeCut: false, cutTicks: 0, sabTicks: 0, sabTarget: -1, skillReadyAt: 0, cutReadyAt: 0, voteCalls: 0, fixes: 0, rescues: 0,
  };
}

interface Meeting {
  by: number;
  endsTick: number;
  votes: Map<number, number>;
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

const HZ = NET.SIM_HZ;
const SEAT_HOLD_TICKS = Math.round(INTERACT.SEAT_HOLD_SEC * HZ);
const GRAB_TICKS = Math.round(SEAT.GRAB_HOLD_SEC * HZ);
const TAP_TICKS = Math.round(SEAT.TAP_MAX_SEC * HZ);
const RESCUE_TICKS = Math.round(TETHER.RESCUE_HOLD_SEC * HZ);
const KIT_TICKS = Math.round(KITS.HOLD_SEC * HZ);
const EDGE_TICKS = Math.round(INERTIA.EDGE_BUFFER_SEC * HZ);
const REPAIR_KEEP_TICKS = Math.round(3 * HZ);
const CUT_TICKS = Math.round(IMPOSTOR.CUT_HOLD_SEC * HZ);
const SAB_TICKS = Math.round(IMPOSTOR.SABOTAGE_HOLD_SEC * HZ);
/** 內鬼破壞：看著哪一種零件 → 造成哪一種故障 */
const SABOTAGE_FAULT: Record<string, FaultId> = { wheel: 'loose', susp: 'susp', engine: 'stall', hood: 'hood', windshield: 'mud', battery: 'battery' };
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
  readonly control: VehicleControl = { mode: 'parked', throttle: 0, brake: 0, steer: 0 };
  // ── Phase 2：零件、故障、工具 ──
  parts: CarParts = makeCarParts();
  faultTimers: FaultTimers = makeFaultTimers();
  nitroTicks = 0;
  /** 修理進度：目標編號 → 已累計 tick、最後一次有人修的 tick */
  repairs = new Map<number, { ticks: number; last: number }>();
  wearAt = 0;
  seatReqUntil = 0;
  // ── Phase 3、4 ──
  impostorId = 0;
  meeting: Meeting | null = null;
  lastMeetingEnd = 0;
  ejected = 0;
  /** 比賽中離開的玩家（結算仍要列出，D-039：身分在結算公開） */
  private departed: RaceResult['players'] = [];
  director: Director = makeDirector();
  private rngState = createRng(1);
  private readonly mods = makeVehicleMods();
  private readonly inertia = makeInertiaResult();

  rng(): number { return this.rngState.next(); }
  /** 測試鉤子：直接觸發故障 */
  debugFault(f: string, wheel = 0): boolean {
    if (this.phase !== 'race' && this.phase !== 'countdown') return false;
    return startFault(this, f as FaultId, wheel, 'test');
  }
  /** 測試鉤子：叫出無人機 */
  debugDrone(): boolean {
    if (this.phase !== 'race') return false;
    return spawnDrone(this, 'test');
  }
  setPaint(p: RoomPlayer, paint: string): void {
    if (PAINTS.some((x) => x.id === paint)) p.paint = paint;
  }
  get hasImpostor(): boolean {
    return this.impostorId !== 0;
  }
  log(msg: string): void { this.opts.log(msg); }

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
      ...phase2Fields(),
    };
    if (this.nextPlayerId > 250) this.nextPlayerId = 1;
    this.players.push(p);
    if (!this.hostId) this.hostId = p.id;
    this.touch();
    this.broadcastRoom();
    return p;
  }

  /** 房主加入 AI 隊友（D-044） */
  addBot(by: RoomPlayer): ErrorCode | null {
    if (by.id !== this.hostId) return 'NOT_HOST';
    if (this.tutorial) return 'BAD_REQUEST';
    const n = this.players.filter((p) => p.brain).length;
    const name = BOT.NAMES[n % BOT.NAMES.length];
    const r = this.addPlayer({ token: `bot-${this.code}-${this.nextPlayerId}`, name, link: null, rtt: 0 });
    if (typeof r === 'string') return r;
    r.brain = makeBrain();
    r.ready = true;
    this.log(`room ${this.code}: AI ${name} joined`);
    this.broadcastRoom();
    return null;
  }

  /** 送 AI 的輸入（不經過網路驗證） */
  enqueueBot(p: RoomPlayer, f: InputFrame): void {
    p.queue.length = 0;
    p.queue.push(f);
  }

  botSeat(p: RoomPlayer): void {
    if (this.driverId) return;
    this.seat(p);
  }

  botLeaveSeat(p: RoomPlayer, req: RoomPlayer): void {
    leaveSeat(p.motion);
    if (this.driverId === p.id) this.driverId = 0;
    this.broadcast({ t: 'evt', e: 'seat', id: p.id, seated: false });
    this.parts.seatReq = 0;
    if (req.connected && !req.tethered && !req.motion.seated) this.seat(req);
  }

  botFix(p: RoomPlayer, target: Target, f: FaultId): void {
    if (targetFault(target, this.parts) === f) fixFault(this, target, f, p);
  }

  botRescue(p: RoomPlayer, victim: RoomPlayer): void {
    if (!victim.tethered || victim.ropeCut) return;
    p.rescues++;
    this.returnToCar(victim, 'rescue', p.id);
  }

  botSwat(p: RoomPlayer): void {
    p.motion.pitch = 1;
    trySwat(this, p, p.motion);
  }

  /** 還在線上的真人 */
  get humans(): RoomPlayer[] {
    return this.players.filter((p) => !p.brain);
  }

  removePlayer(id: number, reason: 'kicked' | 'left' | 'closed'): void {
    const idx = this.players.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const [p] = this.players.splice(idx, 1);
    if (this.driverId === id) this.driverId = 0;
    if (this.phase === 'race' || this.phase === 'countdown') this.departed.push(this.statsOf(p));
    p.session.link?.sendJson({ t: 'left', reason });
    if (this.hostId === id) {
      // 房主轉移給下一位（依加入順序，優先在線玩家）
      const next = [...this.players].sort((a, b) => Number(b.connected) - Number(a.connected) || a.joinOrder - b.joinOrder)[0];
      this.hostId = next ? next.id : 0;
      if (next) this.opts.log(`room ${this.code}: host -> ${next.name}`);
    }
    if (this.humans.length === 0) {
      // 只剩 AI：關房
      this.players.length = 0;
      this.closed = true;
      return;
    }
    if (this.hostId && this.players.find((pp) => pp.id === this.hostId)?.brain) {
      const human = this.humans[0];
      this.hostId = human.id;
    }
    if (this.phase !== 'lobby' && this.phase !== 'results' && this.humans.every((pp) => !pp.connected)) {
      // 比賽中所有人都離開
      this.endRace('abandoned');
    } else if ((this.phase === 'race' || this.phase === 'countdown') && id === this.impostorId) {
      // 內鬼中途離開：車組員獲勝
      this.endRace('caught');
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
    p.motion.crouch = true; // 「停在原地並自動抓握」：蹲低＋抓握（慣性判定時視為抓握）
    this.dropTool(p);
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
      if (this.meeting) {
        link.sendJson({ t: 'meeting', by: this.meeting.by, endsTick: this.meeting.endsTick });
        link.sendJson({ t: 'ballots', voted: [...this.meeting.votes.keys()] });
      }
    }
    this.broadcastRoom();
  }

  /** 大廳以外的指令：再來一局、回到大廳 */
  voteAgain(p: RoomPlayer): void {
    if (this.phase !== 'results') return;
    p.againVote = true;
    const connected = this.players.filter((pp) => pp.connected);
    if (connected.length === this.capacity && connected.every((pp) => pp.againVote || pp.brain) && connected.some((pp) => !pp.brain)) {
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
      role: p.role,
      hasImpostor: this.hasImpostor,
      paint: (this.players.find((pp) => pp.id === this.hostId) ?? p).paint,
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
    // 身分分配（Phase 3）：用伺服器亂數（不是道路種子，客戶端推算不出來）；教學與不足 3 人沒有內鬼
    this.impostorId = 0;
    // 內鬼只從真人裡抽（AI 一律是車組員）；至少要 2 位真人
    const humans = this.humans;
    if (!this.tutorial && this.players.length >= ROSTER.total && humans.length >= 2) {
      const pick = (this.opts.randomSeed() >>> 0) % humans.length;
      this.impostorId = humans[pick].id;
    }
    this.meeting = null;
    this.lastMeetingEnd = 0;
    this.ejected = 0;
    this.departed = [];
    this.countdownTick = this.tick;
    const cd = this.hasImpostor && !this.dev ? RACE.ROLE_COUNTDOWN_SEC : RACE.COUNTDOWN_SEC;
    this.raceTick = this.tick + Math.round(cd * NET.SIM_HZ);
    this.driverId = 0;
    this.everDriven = false;
    this.result = null;
    this.impacts = 0;
    this.hpCurve = [];
    this.inputRejected = 0;
    this.startedAt = new Date(this.opts.now()).toISOString();
    this.rngState = createRng(this.seed ^ 0x9e3779b9);
    resetCarParts(this);
    this.seatReqUntil = 0;
    this.players.forEach((p, i) => {
      const paint = p.paint;
      Object.assign(p, phase2Fields());
      p.paint = paint;
      p.motion = makePlayerMotion(i);
      p.queue.length = 0;
      p.lastSeq = 0;
      p.ackSeq = 0;
      p.lastInput = makeInputFrame();
      p.holdTicks = 0;
      p.driveTicks = 0;
      p.againVote = false;
      p.ready = !!p.brain;
      if (p.brain) p.brain = makeBrain();
      p.role = this.impostorId === 0 ? 'none' : p.id === this.impostorId ? 'impostor' : 'crew';
      p.skillReadyAt = this.raceTick + Math.round(IMPOSTOR.FIRST_SKILL_SEC * HZ);
      p.cutReadyAt = p.skillReadyAt;
    });
    resetDirector(this);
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
    this.meeting = null;
    let winner: Winner = 'none';
    if (this.hasImpostor) {
      if (reason === 'finish' || reason === 'caught') winner = 'crew';
      else if (reason !== 'abandoned') winner = 'impostor';
    } else if (reason === 'finish') winner = 'crew';
    const result: RaceResult = {
      reason,
      distance: Math.max(0, Math.min(RACE.FINISH_DISTANCE, v.s)),
      timeSec: raceTicks / NET.SIM_HZ,
      hp: v.hp,
      impacts: this.impacts,
      players: [...this.players.map((p) => this.statsOf(p)), ...this.departed],
      winner,
      ejected: this.ejected,
    };
    this.result = result;
    for (const p of this.players) {
      p.againVote = false;
      if (p.motion.seated) leaveSeat(p.motion);
      if (p.tethered) { p.tethered = false; placeOnCar(p.motion, RETURN_POINT.x, RETURN_POINT.z); }
      p.act = 0; p.actProg = 0;
    }
    this.opts.log(`room ${this.code}: race end ${reason} winner=${winner} ${result.distance.toFixed(0)}m ${result.timeSec.toFixed(1)}s`);
    this.broadcast({ t: 'results', result, votes: [] });
    this.broadcastRoom();
    this.opts.onMatchEnd?.({
      code: this.code,
      seed: this.seed,
      straight: this.straightRoad,
      tutorial: this.tutorial,
      startedAt: this.startedAt,
      result,
      hpCurve: this.hpCurve,
      inputRejected: this.inputRejected,
    });
  }

  private returnToLobby(): void {
    this.phase = 'lobby';
    this.road = null;
    this.vehicle = null;
    this.driverId = 0;
    for (const p of this.players) { p.ready = !!p.brain; p.againVote = false; }
    // 結算期間斷線且已逾時的玩家在此移除
    this.touch();
    this.broadcastRoom();
  }

  private voteIds(): number[] {
    return this.players.filter((p) => p.againVote || p.brain).map((p) => p.id);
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
    const b = f.buttons;
    const pressed = b & ~p.prevButtons;
    p.prevButtons = b;
    p.lastInput = f;
    p.ackSeq = f.seq;
    m.yaw = f.yaw;
    m.pitch = f.pitch;
    p.act = ACT.NONE;
    p.actProg = 0;
    p.actAux = 0;

    // 被甩飛：只能連按爬回（移動、互動都無效）
    if (p.tethered) {
      p.grip = false;
      if (p.ropeCut) { p.act = ACT.NONE; return; }
      if ((pressed & BTN.CLIMB) !== 0) { p.climb += 1 / TETHER.CLIMB_PRESSES + 1e-6; p.climbAt = this.tick; }
      if (p.climb >= 1) { this.returnToCar(p, 'climb'); return; }
      p.act = ACT.CLIMB;
      p.actProg = p.climb;
      return;
    }

    const wantsInteract = (b & BTN.INTERACT) !== 0;
    if (m.seated) {
      p.grip = false;
      if ((pressed & BTN.NITRO) !== 0 && this.phase === 'race') tryNitro(this);
      if ((b & BTN.EXIT_SEAT) !== 0) {
        leaveSeat(m);
        if (this.driverId === p.id) this.driverId = 0;
        this.broadcast({ t: 'evt', e: 'seat', id: p.id, seated: false });
        // 同意讓位：請求者在駕駛座旁就直接坐上
        const req = this.parts.seatReq ? this.players.find((o) => o.id === this.parts.seatReq) : undefined;
        this.parts.seatReq = 0;
        if (req && req.connected && !req.tethered && !req.motion.seated && inSeatRange(req.motion, INTERACT.SEAT_RANGE + 0.6)) this.seat(req);
      }
      return;
    }

    // 抓握：附近有抓握點才抓得到；抓握中不能走動
    p.grip = (b & BTN.GRIP) !== 0 && findGrip(m) >= 0;
    const moveX = p.grip ? 0 : f.moveX, moveY = p.grip ? 0 : f.moveY;

    let handled = false;
    // ── 無人機：站在車頂往上看，按互動鍵打它 ──
    if ((pressed & BTN.INTERACT) !== 0 && this.phase === 'race' && trySwat(this, p, m)) handled = true;
    // ── 內鬼技能（按住破壞鍵）──
    if (!handled && p.role === 'impostor' && (b & BTN.SABOTAGE) !== 0 && this.phase === 'race' && !this.meeting) {
      handled = this.impostorSkill(p, f, (pressed & BTN.SABOTAGE) !== 0);
    } else { p.cutTicks = 0; p.sabTicks = 0; }
    // ── 駕駛座 ──
    if (inSeatRange(m, INTERACT.SEAT_RANGE)) {
      if (this.driverId === 0) {
        p.seatPressTicks = 0;
        if (wantsInteract) {
          handled = true;
          p.holdTicks++;
          p.act = ACT.SEAT;
          p.actProg = p.holdTicks / SEAT_HOLD_TICKS;
          if (p.holdTicks >= SEAT_HOLD_TICKS) { p.holdTicks = 0; this.seat(p); return; }
        } else p.holdTicks = 0;
      } else if (wantsInteract) {
        handled = true;
        p.seatPressTicks++;
        if (p.seatPressTicks > TAP_TICKS && this.tick >= p.grabCooldownUntil) {
          p.act = ACT.GRAB;
          p.actProg = (p.seatPressTicks - TAP_TICKS) / GRAB_TICKS;
          if (p.seatPressTicks - TAP_TICKS >= GRAB_TICKS) this.grabSeat(p);
        }
      } else {
        if (p.seatPressTicks > 0 && p.seatPressTicks <= TAP_TICKS && this.parts.seatReq !== p.id) {
          this.parts.seatReq = p.id;
          this.seatReqUntil = this.tick + SEAT.REQUEST_SEC * HZ;
          this.broadcast({ t: 'evt', e: 'seatReq', id: p.id });
        }
        p.seatPressTicks = 0;
      }
    } else { p.holdTicks = 0; p.seatPressTicks = 0; }

    // ── 救援：在車尾長按互動，把被甩飛的隊友拉回來 ──
    const victim = this.players.find((o) => o.tethered && !o.ropeCut);
    if (!handled && victim && wantsInteract && m.z >= TETHER.RESCUE_MIN_Z && m.layer === 0) {
      handled = true;
      p.rescueTicks++;
      p.act = ACT.RESCUE;
      p.actProg = p.rescueTicks / RESCUE_TICKS;
      p.actAux = victim.id;
      if (p.rescueTicks >= RESCUE_TICKS) { p.rescueTicks = 0; p.rescues++; this.returnToCar(victim, 'rescue', p.id); }
    } else p.rescueTicks = 0;

    // ── 看向零件、工具、修補包 ──
    if (!handled && this.phase === 'race') {
      const eyeY = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
      const target = pickTarget(m.x, eyeY, m.z, f.yaw, f.pitch, INTERACT.PART_RANGE, this.droppedTools());
      const ti = target ? TARGETS.indexOf(target) : -1;
      if (target && target.kind === 'tool') {
        p.kitTicks = 0;
        if ((pressed & BTN.INTERACT) !== 0) this.takeTool(p, target.index);
      } else if (target && target.kind === 'kit') {
        if (wantsInteract && this.parts.kits > 0 && this.vehicle!.hp < 100) {
          p.kitTicks++;
          p.act = ACT.KIT;
          p.actProg = p.kitTicks / KIT_TICKS;
          if (p.kitTicks >= KIT_TICKS) {
            p.kitTicks = 0;
            this.parts.kits--;
            this.vehicle!.hp = Math.min(100, this.vehicle!.hp + KITS.HEAL);
            this.broadcast({ t: 'evt', e: 'kit', by: p.id, left: this.parts.kits });
          }
        } else p.kitTicks = 0;
      } else {
        p.kitTicks = 0;
        const fault = target ? targetFault(target, this.parts) : null;
        if (target && fault && (b & BTN.REPAIR) !== 0) {
          const spec = FAULT_SPEC[fault];
          const need = Math.round(spec.repairSec * HZ);
          const ok = spec.tool === null || (p.tool >= 0 && TOOL_IDS[p.tool] === spec.tool);
          let r = this.repairs.get(ti);
          if (!r) { r = { ticks: 0, last: this.tick }; this.repairs.set(ti, r); }
          if (ok) {
            r.ticks++;
            r.last = this.tick;
            p.act = ACT.REPAIR;
            p.actAux = ti;
            p.actProg = r.ticks / need;
            if (r.ticks >= need) { this.repairs.delete(ti); fixFault(this, target, fault, p); }
          }
        }
      }
    }

    stepPlayerMotion(m, { moveX, moveY, yaw: f.yaw, pitch: f.pitch, crouch: (b & BTN.CROUCH) !== 0 }, SIM_DT);
    quantizeMotion(m);
  }

  /** 內鬼技能：車尾剪繩 → 看著零件破壞 → 其他地方呼叫無人機。回傳是否佔用了這一 tick 的互動 */
  private impostorSkill(p: RoomPlayer, f: InputFrame, justPressed: boolean): boolean {
    const m = p.motion;
    // 剪繩：車尾、有人被甩飛（外觀跟救援一樣）
    const victim = this.players.find((o) => o.tethered && !o.ropeCut && o !== p);
    if (victim && m.z >= TETHER.RESCUE_MIN_Z && m.layer === 0) {
      p.sabTicks = 0;
      if (this.tick < p.cutReadyAt) { p.cutTicks = 0; return true; }
      p.cutTicks++;
      p.act = ACT.CUT;
      p.actProg = p.cutTicks / CUT_TICKS;
      p.actAux = victim.id;
      if (p.cutTicks >= CUT_TICKS) {
        p.cutTicks = 0;
        p.cutReadyAt = this.tick + IMPOSTOR.CUT_COOLDOWN_SEC * HZ;
        this.cutRope(victim, p);
      }
      return true;
    }
    p.cutTicks = 0;
    if (this.tick < p.skillReadyAt) { p.sabTicks = 0; return false; }
    // 破壞零件（外觀跟修理一樣）
    const eyeY = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
    const target = pickTarget(m.x, eyeY, m.z, f.yaw, f.pitch, INTERACT.PART_RANGE, []);
    const fault = target ? SABOTAGE_FAULT[target.kind] : undefined;
    if (target && fault && !targetFault(target, this.parts)) {
      const ti = TARGETS.indexOf(target);
      if (p.sabTarget !== ti) { p.sabTarget = ti; p.sabTicks = 0; }
      p.sabTicks++;
      p.act = ACT.SABOTAGE;
      p.actProg = p.sabTicks / SAB_TICKS;
      p.actAux = ti;
      if (p.sabTicks >= SAB_TICKS) {
        p.sabTicks = 0;
        const wheel = target.kind === 'wheel' || target.kind === 'susp' ? target.index : 0;
        if (startFault(this, fault, wheel, `sabotage by ${p.name}`)) p.skillReadyAt = this.tick + IMPOSTOR.SKILL_COOLDOWN_SEC * HZ;
      }
      return true;
    }
    p.sabTicks = 0;
    // 呼叫無人機：其他地方按一下
    if (justPressed && spawnDrone(this, `called by ${p.name}`)) {
      p.skillReadyAt = this.tick + IMPOSTOR.SKILL_COOLDOWN_SEC * HZ;
      return true;
    }
    return false;
  }

  private statsOf(p: RoomPlayer): RaceResult['players'][number] {
    return { id: p.id, name: p.name, character: p.character, driveSec: p.driveTicks / NET.SIM_HZ, role: p.role, fixes: p.fixes, rescues: p.rescues };
  }

  private cutRope(victim: RoomPlayer, by: RoomPlayer): void {
    victim.ropeCut = true;
    victim.tetherTicks = 0;
    victim.climb = 0;
    this.log(`room ${this.code}: ${by.name} cut ${victim.name}'s rope`);
    this.broadcast({ t: 'evt', e: 'cut', id: victim.id });
    botsOnCut(this, victim.id);
  }

  // ───────────────────────────── 投票（Phase 3）─────────────────────────────

  callVote(p: RoomPlayer): ErrorCode | null {
    if (this.phase !== 'race' || !this.hasImpostor || this.meeting) return 'VOTE_UNAVAILABLE';
    if (p.voteCalls >= VOTE.CALLS_PER_PLAYER) return 'VOTE_UNAVAILABLE';
    if (this.tick - this.raceTick < VOTE.MIN_RACE_SEC * HZ) return 'VOTE_UNAVAILABLE';
    if (this.lastMeetingEnd && this.tick - this.lastMeetingEnd < VOTE.COOLDOWN_SEC * HZ) return 'VOTE_UNAVAILABLE';
    p.voteCalls++;
    this.meeting = { by: p.id, endsTick: this.tick + VOTE.DURATION_SEC * HZ, votes: new Map() };
    this.log(`room ${this.code}: ${p.name} called a vote`);
    this.broadcast({ t: 'meeting', by: p.id, endsTick: this.meeting.endsTick });
    return null;
  }

  castVote(p: RoomPlayer, target: number): ErrorCode | null {
    const mt = this.meeting;
    if (!mt || this.phase !== 'race') return 'VOTE_UNAVAILABLE';
    if (mt.votes.has(p.id)) return 'VOTE_UNAVAILABLE';
    if (!Number.isInteger(target) || target === p.id || (target !== 0 && !this.players.some((o) => o.id === target))) return 'BAD_REQUEST';
    mt.votes.set(p.id, target);
    this.broadcast({ t: 'ballots', voted: [...mt.votes.keys()] });
    const voters = this.players.filter((o) => o.connected);
    if (voters.every((o) => mt.votes.has(o.id))) this.resolveVote();
    return null;
  }

  private resolveVote(): void {
    const mt = this.meeting;
    if (!mt) return;
    this.meeting = null;
    this.lastMeetingEnd = this.tick;
    const counts = new Map<number, number>();
    for (const t of mt.votes.values()) counts.set(t, (counts.get(t) ?? 0) + 1);
    const tally: VoteTally[] = [...counts].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n || a.id - b.id);
    const top = tally.find((x) => x.id !== 0 && x.n >= VOTE.MAJORITY);
    const ejected = top ? top.id : 0;
    this.log(`room ${this.code}: vote result ${tally.map((x) => `${x.id}:${x.n}`).join(' ')} ejected=${ejected}`);
    this.broadcast({ t: 'verdict', tally, ejected });
    if (ejected) {
      this.ejected = ejected;
      this.endRace(ejected === this.impostorId ? 'caught' : 'misvote');
    }
  }

  private seat(p: RoomPlayer): void {
    placeInSeat(p.motion);
    this.driverId = p.id;
    this.everDriven = true;
    if (this.parts.seatReq === p.id) this.parts.seatReq = 0;
    this.broadcast({ t: 'evt', e: 'seat', id: p.id, seated: true });
  }

  /** 強行搶奪：原駕駛被擠到座位旁，全車都看得到 */
  private grabSeat(p: RoomPlayer): void {
    const d = this.players.find((o) => o.id === this.driverId);
    p.seatPressTicks = 0;
    p.grabCooldownUntil = this.tick + SEAT.GRAB_COOLDOWN_SEC * HZ;
    if (d) {
      leaveSeat(d.motion);
      this.broadcast({ t: 'evt', e: 'seat', id: d.id, seated: false });
    }
    this.driverId = 0;
    this.log(`room ${this.code}: ${p.name} grabbed the wheel`);
    this.broadcast({ t: 'evt', e: 'grab', id: p.id, from: d ? d.id : 0 });
    this.seat(p);
  }

  private droppedTools(): { index: number; x: number; y: number; z: number }[] {
    const out: { index: number; x: number; y: number; z: number }[] = [];
    this.parts.tools.forEach((t, i) => { if (t.holder === HOLDER_DROPPED) out.push({ index: i, x: t.x, y: t.y, z: t.z }); });
    return out;
  }

  /** 拿工具：手上已有的放回工具箱原位；看著自己工具的空格＝放回 */
  private takeTool(p: RoomPlayer, idx: number): void {
    const t = this.parts.tools[idx];
    if (p.tool === idx) { this.rackTool(p); return; }
    if (t.holder !== HOLDER_RACK && t.holder !== HOLDER_DROPPED) return; // 別人拿著
    this.rackTool(p);
    t.holder = p.id;
    p.tool = idx;
  }

  private rackTool(p: RoomPlayer): void {
    if (p.tool < 0) return;
    const t = this.parts.tools[p.tool];
    t.holder = HOLDER_RACK; t.x = 0; t.y = 0; t.z = 0;
    p.tool = -1;
  }

  /** 工具掉在玩家腳邊（被甩飛、斷線） */
  private dropTool(p: RoomPlayer): void {
    if (p.tool < 0) return;
    const t = this.parts.tools[p.tool];
    t.holder = HOLDER_DROPPED;
    t.x = p.motion.x; t.y = p.motion.y; t.z = p.motion.z;
    p.tool = -1;
  }

  private fling(p: RoomPlayer): void {
    if (p.motion.seated || p.brain) return; // AI 抓得很穩，不會被甩飛
    this.dropTool(p);
    p.tethered = true;
    p.tetherTicks = 0;
    p.climb = 0;
    p.edgeTicks = 0;
    p.grip = false;
    p.motion.crouch = false;
    this.placeTethered(p);
    this.log(`room ${this.code}: ${p.name} flung off`);
    this.broadcast({ t: 'evt', e: 'fling', id: p.id });
  }

  private placeTethered(p: RoomPlayer): void {
    const m = p.motion;
    const sway = Math.sin(this.tick * 0.11 + p.id) * 0.35;
    m.x = TETHER_HITCH.x + sway;
    m.y = 0.05;
    // 繩子被剪斷：越掉越遠（最多 30 m）
    m.z = TETHER_HITCH.z + TETHER.LENGTH + (p.ropeCut ? Math.min(30, p.tetherTicks * 0.5) : 0);
  }

  private returnToCar(p: RoomPlayer, how: 'climb' | 'rescue' | 'respawn', by?: number): void {
    p.tethered = false;
    p.ropeCut = false;
    p.climb = 0;
    p.tetherTicks = 0;
    p.act = 0;
    p.actProg = 0;
    const pt = how === 'respawn' ? RESPAWN_POINT : RETURN_POINT;
    placeOnCar(p.motion, pt.x, pt.z);
    if (how === 'respawn' && this.vehicle) this.vehicle.hp = Math.max(0, this.vehicle.hp - TETHER.RESPAWN_HP_PENALTY);
    this.broadcast({ t: 'evt', e: 'back', id: p.id, how, ...(by ? { by } : {}) });
  }

  /** 每 tick：慣性滑動、甩飛判定、安全繩拖行與重生倒數 */
  private tickBodies(): void {
    if (this.phase !== 'race') return;
    const v = this.vehicle!;
    for (const p of this.players) {
      const m = p.motion;
      if (p.tethered) {
        p.tetherTicks++;
        // 停止連按 0.5 秒後進度才開始下降
        if (this.tick - p.climbAt > HZ / 2) p.climb = Math.max(0, p.climb - TETHER.CLIMB_DECAY_PER_SEC * SIM_DT);
        this.placeTethered(p);
        const left = (p.ropeCut ? TETHER.RESPAWN_CUT_SEC : TETHER.RESPAWN_SEC) * HZ - p.tetherTicks;
        p.act = ACT.CLIMB;
        p.actProg = p.climb;
        p.actAux = Math.max(0, Math.min(255, Math.ceil(left / HZ * 10)));
        if (left <= 0) this.returnToCar(p, 'respawn');
        continue;
      }
      if (m.seated) { p.edgeTicks = 0; continue; }
      const gripping = p.grip || !p.connected;
      applyInertia(m, v.gLat, v.gLong, gripping, SIM_DT, this.inertia);
      if (this.inertia.atEdge) {
        p.edgeTicks++;
        if (p.edgeTicks >= EDGE_TICKS) this.fling(p);
      } else if (!this.inertia.sliding) p.edgeTicks = 0;
    }
    // 放開修理鍵超過 3 秒：進度歸零
    for (const [k, r] of this.repairs) if (this.tick - r.last > REPAIR_KEEP_TICKS) this.repairs.delete(k);
  }

  private processInputs(): void {
    for (const p of this.players) {
      if (!p.connected) continue;
      const n = p.queue.length > NET.INPUT_CATCHUP_THRESHOLD ? 2 : 1;
      for (let k = 0; k < n && p.queue.length > 0; k++) this.applyInput(p, p.queue.shift()!);
    }
    this.tickBodies();
    separatePlayers(this.players.filter((p) => !p.tethered).map((p) => p.motion));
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
    ctl.mods = vehicleMods(this.parts, this.mods);
    this.events.impacts.length = 0;
    stepVehicle(v, ctl, road, SIM_DT, this.phase === 'race' ? this.events : null);
    for (const imp of this.events.impacts) {
      this.impacts++;
      onImpactFaults(this, imp);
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
    tickBots(this);
    this.processInputs();
    botsPost(this);
    this.stepCar();
    if (this.phase === 'race') { tickCarSystems(this); tickDirector(this); }
    if (this.meeting && this.phase === 'race' && this.tick >= this.meeting.endsTick) this.resolveVote();
    if (this.parts.seatReq && this.tick >= this.seatReqUntil) this.parts.seatReq = 0;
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
      sp.flags = (p.connected ? PF.CONNECTED : 0) | (m.crouch ? PF.CROUCH : 0) | (m.seated ? PF.SEATED : 0) | (p.act ? PF.INTERACTING : 0)
        | (p.grip ? PF.GRIP : 0) | (p.tethered ? PF.TETHERED : 0) | (p.edgeTicks > 0 ? PF.EDGE : 0) | (p.ropeCut ? PF.ROPE_CUT : 0);
      sp.layer = m.layer;
      sp.x = m.x; sp.y = m.y; sp.z = m.z;
      sp.yaw = m.yaw; sp.pitch = m.pitch;
      sp.hold = Math.min(1, p.actProg);
      sp.act = p.act;
      sp.aux = p.actAux;
      sp.tool = p.tool >= 0 ? toolCode(TOOL_IDS[p.tool]) : 0;
    });
    s.car.parts = this.parts;
    const dr = this.director.drone;
    s.drone.state = dr.state; s.drone.x = dr.x; s.drone.y = dr.y; s.drone.z = dr.z;
    s.drone.timer = dr.state === 2 ? dr.ticks / HZ : 0; s.drone.hits = dr.hits;
    s.collapseGap = collapseGap(this);
    for (const p of this.players) {
      const link = p.session.link;
      if (!p.connected || !link) continue;
      if (link.bufferedAmount() > MAX_BUFFERED) continue; // 客戶端塞車時跳過，不要無限排隊
      s.ack = p.ackSeq;
      // 資訊隔離：內鬼的剪繩／破壞動作，其他人看到的是救援／修理；技能冷卻只給內鬼自己
      const mine = p.role === 'impostor';
      s.skillCd = mine ? Math.max(0, Math.ceil((p.skillReadyAt - this.tick) / HZ)) : 0;
      s.cutCd = mine ? Math.max(0, Math.ceil((p.cutReadyAt - this.tick) / HZ)) : 0;
      this.players.forEach((o, i) => {
        const sp = s.players[i];
        sp.act = o.act;
        if (o !== p) {
          // 進度條用救援的速度顯示，看不出比較快
          if (o.act === ACT.CUT) { sp.act = ACT.RESCUE; sp.hold = Math.min(1, o.cutTicks / RESCUE_TICKS); }
          else if (o.act === ACT.SABOTAGE) sp.act = ACT.REPAIR;
        }
      });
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
        bot: !!p.brain,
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
