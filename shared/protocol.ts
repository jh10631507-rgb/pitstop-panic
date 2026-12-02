/**
 * 通訊協定：控制訊息用 JSON 文字，高頻資料（輸入 30 Hz、快照 20 Hz）用小端序二進位。
 * 格式說明見 docs/PROTOCOL.md。改動欄位時兩邊（伺服器、客戶端）同時生效，並更新 PROTOCOL_VERSION。
 */
import type { VehicleState } from './vehicle.ts';
import type { CarParts } from './parts.ts';
import { makeCarParts, copyCarParts, TOOL_IDS } from './parts.ts';

// ───────────────────────────── 共用型別 ─────────────────────────────

export const CHARACTER_IDS = ['cone', 'can', 'nut'] as const;
export type CharacterId = typeof CHARACTER_IDS[number];

export type RoomPhase = 'lobby' | 'countdown' | 'race' | 'results';
export const PHASE_CODE: Record<RoomPhase, number> = { lobby: 0, countdown: 1, race: 2, results: 3 };
export const PHASE_FROM_CODE: RoomPhase[] = ['lobby', 'countdown', 'race', 'results'];

export type ResultReason = 'finish' | 'destroyed' | 'timeout' | 'abandoned'
  /** 投票投出內鬼（Phase 3） */
  | 'caught'
  /** 投票投出車組員：內鬼獲勝 */
  | 'misvote';

/** 身分（Phase 3）。none = 教學關卡或人數不足，沒有內鬼 */
export type Role = 'crew' | 'impostor' | 'none';
export type Winner = 'crew' | 'impostor' | 'none';

export interface LobbyPlayerView {
  id: number;
  name: string;
  character: CharacterId;
  ready: boolean;
  host: boolean;
  ping: number;
  connected: boolean;
  /** AI 隊友（D-044） */
  bot?: boolean;
}

export interface RoomView {
  code: string;
  phase: RoomPhase;
  hostId: number;
  maxPlayers: number;
  players: LobbyPlayerView[];
  dev: boolean;
  /** 教學關卡（單人、不能被加入） */
  tutorial: boolean;
}

export interface RaceStartInfo {
  seed: number;
  straight: boolean;
  /** 教學關卡：客戶端顯示目標清單 */
  tutorial: boolean;
  /** 這一局的時間上限（秒） */
  timeLimitSec: number;
  youId: number;
  players: { id: number; name: string; character: CharacterId }[];
  /** 你的身分：只有自己知道（資訊隔離，規格第 13 節） */
  role: Role;
  /** 這一局有沒有內鬼（大家都知道） */
  hasImpostor: boolean;
  /** 車漆（房主在車庫選的，Phase 5） */
  paint: string;
  /** 倒數開始的 tick */
  countdownTick: number;
  /** 比賽開始（發車）的 tick */
  raceTick: number;
}

export interface RaceResult {
  reason: ResultReason;
  distance: number;
  timeSec: number;
  hp: number;
  impacts: number;
  /** 每位玩家的統計（駕駛時間、修好幾個故障、救回幾次隊友）；身分在結算時公開 */
  players: { id: number; name: string; character: CharacterId; driveSec: number; role: Role; fixes: number; rescues: number }[];
  /** 勝方（Phase 3） */
  winner: Winner;
  /** 被投票投出的玩家（0 = 沒有） */
  ejected: number;
}

export interface VoteTally { id: number; n: number }

export type ErrorCode =
  | 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'ROOM_IN_PROGRESS' | 'NOT_HOST' | 'NOT_READY'
  | 'BAD_REQUEST' | 'VOTE_UNAVAILABLE' | 'NAME_INVALID' | 'CHARACTER_TAKEN' | 'VERSION' | 'RATE_LIMIT' | 'NOT_IN_ROOM'
  /** artifact 版：這個檢視無法多人連線（客戶端自己產生） */
  | 'OFFLINE';

// ─────────────────────────── 客戶端 → 伺服器 ───────────────────────────

export type ClientMessage =
  | { t: 'hello'; v: number; name: string; uid: string; token?: string }
  | { t: 'create'; dev?: { straightRoad?: boolean }; tutorial?: boolean }
  | { t: 'join'; code: string }
  | { t: 'quick' }
  | { t: 'leave' }
  | { t: 'ready'; ready: boolean }
  | { t: 'char'; character: CharacterId }
  | { t: 'name'; name: string }
  | { t: 'kick'; id: number }
  | { t: 'start' }
  | { t: 'again' }
  | { t: 'tolobby' }
  /** 比賽中發起投票（每人每局一次） */
  | { t: 'callVote' }
  /** 房主加入 AI 隊友（大廳；踢人用 kick） */
  | { t: 'addBot' }
  /** 車庫選的車漆（大廳中；房主的車漆就是比賽用車的顏色） */
  | { t: 'paint'; paint: string }
  /** 投票：玩家 id，0 = 跳過 */
  | { t: 'vote'; target: number }
  | { t: 'ping'; ct: number; rtt?: number };

// ─────────────────────────── 伺服器 → 客戶端 ───────────────────────────

export type ServerMessage =
  | { t: 'welcome'; token: string; resumed: boolean }
  | { t: 'room'; room: RoomView; youId: number }
  | { t: 'left'; reason: 'kicked' | 'closed' | 'left' | 'host' }
  | { t: 'start'; info: RaceStartInfo }
  | { t: 'phase'; phase: RoomPhase; tick: number }
  | { t: 'results'; result: RaceResult; votes: number[] }
  | { t: 'votes'; votes: number[] }
  | { t: 'evt'; e: 'impact'; side: number; speed: number; damage: number }
  | { t: 'evt'; e: 'seat'; id: number; seated: boolean }
  | { t: 'evt'; e: 'fault'; fault: string; target: number }
  | { t: 'evt'; e: 'fixed'; fault: string; target: number; by: number }
  | { t: 'evt'; e: 'nitro'; left: number }
  | { t: 'evt'; e: 'fling'; id: number }
  | { t: 'evt'; e: 'back'; id: number; how: 'climb' | 'rescue' | 'respawn'; by?: number }
  | { t: 'evt'; e: 'kit'; by: number; left: number }
  | { t: 'evt'; e: 'seatReq'; id: number }
  | { t: 'evt'; e: 'grab'; id: number; from: number }
  /** 安全繩被剪斷（不說是誰剪的） */
  | { t: 'evt'; e: 'cut'; id: number }
  /** 壓到道路陷阱 */
  | { t: 'evt'; e: 'trap'; kind: string }
  /** 無人機：incoming 飛來、down 被打掉（by）、bomb 炸彈落下 */
  | { t: 'evt'; e: 'drone'; state: 'incoming' | 'down' | 'bomb'; by?: number }
  /** 崩塌線追上車子 */
  | { t: 'evt'; e: 'collapse' }
  /** 開始投票 */
  | { t: 'meeting'; by: number; endsTick: number }
  /** 誰已經投了（不公開投給誰） */
  | { t: 'ballots'; voted: number[] }
  /** 投票結果：每個選項的票數（0 = 跳過）、被投出的人（0 = 沒有） */
  | { t: 'verdict'; tally: VoteTally[]; ejected: number }
  | { t: 'pong'; ct: number; tick: number }
  | { t: 'err'; code: ErrorCode };

// ───────────────────────────── 二進位：共用 ─────────────────────────────

export const BIN_INPUT = 1;
export const BIN_SNAPSHOT = 2;

export const BTN = {
  CROUCH: 1,
  INTERACT: 2,
  /** 駕駛中按互動鍵：離座（有人請求讓位時＝同意讓位） */
  EXIT_SEAT: 4,
  /** 氮氣（駕駛中；這一 tick 有按下） */
  NITRO: 8,
  /** 抓握（按住 Shift／手機切換） */
  GRIP: 16,
  /** 修理（按住 F） */
  REPAIR: 32,
  /** 爬回車上（被甩飛時連按空白鍵；這一 tick 有按下） */
  CLIMB: 64,
  /** 內鬼技能（按住 G／手機破壞鈕）：車尾剪繩、看著零件破壞、其他地方呼叫無人機 */
  SABOTAGE: 128,
} as const;

const TAU = Math.PI * 2;

function yawToU16(yaw: number): number {
  let t = (yaw / TAU) % 1;
  if (t < 0) t += 1;
  return Math.round(t * 65536) & 0xffff;
}
function u16ToYaw(v: number): number {
  let a = (v / 65536) * TAU;
  if (a > Math.PI) a -= TAU;
  return a;
}
function clampInt(v: number, lo: number, hi: number): number {
  v = Math.round(v);
  return v < lo ? lo : v > hi ? hi : v;
}

// ───────────────────────────── 輸入 ─────────────────────────────

export interface InputFrame {
  seq: number;
  buttons: number;
  /** 右 +1／左 -1 */
  moveX: number;
  /** 前 +1／後 -1 */
  moveY: number;
  /** 相對車輛的視角 */
  yaw: number;
  pitch: number;
  throttle: number;
  brake: number;
  /** 右 +1／左 -1 */
  steer: number;
}

export const INPUT_BYTES = 15;

export function makeInputFrame(): InputFrame {
  return { seq: 0, buttons: 0, moveX: 0, moveY: 0, yaw: 0, pitch: 0, throttle: 0, brake: 0, steer: 0 };
}

export function encodeInput(f: InputFrame, out: Uint8Array = new Uint8Array(INPUT_BYTES)): Uint8Array {
  const dv = new DataView(out.buffer, out.byteOffset, INPUT_BYTES);
  dv.setUint8(0, BIN_INPUT);
  dv.setUint32(1, f.seq >>> 0, true);
  dv.setUint8(5, f.buttons & 0xff);
  dv.setInt8(6, clampInt(f.moveX * 127, -127, 127));
  dv.setInt8(7, clampInt(f.moveY * 127, -127, 127));
  dv.setUint16(8, yawToU16(f.yaw), true);
  dv.setInt16(10, clampInt(f.pitch * 10000, -15000, 15000), true);
  dv.setUint8(12, clampInt(f.throttle * 255, 0, 255));
  dv.setUint8(13, clampInt(f.brake * 255, 0, 255));
  dv.setInt8(14, clampInt(f.steer * 127, -127, 127));
  return out;
}

/** 解碼並驗證；格式錯誤回傳 false（伺服器直接丟棄並記錄） */
export function decodeInput(buf: Uint8Array, out: InputFrame): boolean {
  if (buf.byteLength !== INPUT_BYTES) return false;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (dv.getUint8(0) !== BIN_INPUT) return false;
  out.seq = dv.getUint32(1, true);
  out.buttons = dv.getUint8(5);
  out.moveX = dv.getInt8(6) / 127;
  out.moveY = dv.getInt8(7) / 127;
  out.yaw = u16ToYaw(dv.getUint16(8, true));
  out.pitch = dv.getInt16(10, true) / 10000;
  out.throttle = dv.getUint8(12) / 255;
  out.brake = dv.getUint8(13) / 255;
  out.steer = dv.getInt8(14) / 127;
  return true;
}

const qBuf = new Uint8Array(INPUT_BYTES);
/** 將輸入量化成網路精度（客戶端預測必須使用與伺服器相同的數值） */
export function quantizeInput(f: InputFrame): InputFrame {
  encodeInput(f, qBuf);
  decodeInput(qBuf, f);
  return f;
}

// ───────────────────────────── 快照 ─────────────────────────────

export const PF = {
  CONNECTED: 1,
  CROUCH: 2,
  SEATED: 4,
  /** 正在長按某個互動（act 說明是哪一種） */
  INTERACTING: 8,
  /** 抓握中 */
  GRIP: 16,
  /** 被甩飛，由安全繩拖在車後 */
  TETHERED: 32,
  /** 被推到車身外緣（甩飛前的紅色警示） */
  EDGE: 64,
  /** 安全繩被剪斷（Phase 3） */
  ROPE_CUT: 128,
} as const;

/** 玩家正在做的長按動作（快照 act 欄位） */
export const ACT = {
  NONE: 0,
  /** 空駕駛座長按接手 */
  SEAT: 1,
  /** 強行搶奪駕駛座（全車可見） */
  GRAB: 2,
  /** 從車尾拉回隊友 */
  RESCUE: 3,
  /** 被甩飛時自己爬回（prog = 爬回進度，aux = 重生倒數 ×10） */
  CLIMB: 4,
  /** 修理（aux = 目標編號） */
  REPAIR: 5,
  /** 使用修補包 */
  KIT: 6,
  /** 內鬼剪繩（其他人看到的是 RESCUE） */
  CUT: 7,
  /** 內鬼破壞零件（aux = 目標編號；其他人看到的是 REPAIR） */
  SABOTAGE: 8,
} as const;

/** 無人機狀態（快照） */
export const DRONE_STATE = { NONE: 0, APPROACH: 1, HOVER: 2, FALLING: 3 } as const;

export interface SnapDrone {
  state: number;
  /** 車輛本地座標 */
  x: number; y: number; z: number;
  /** 懸停剩餘秒數 */
  timer: number;
  /** 已經被打了幾下 */
  hits: number;
}

export const CF = {
  RAIL: 1,
  DRIVER: 2,
  LAUNCH: 4,
  PARKED: 8,
} as const;

export interface SnapPlayer {
  id: number;
  flags: number;
  layer: number;
  x: number; y: number; z: number;
  yaw: number;
  pitch: number;
  /** 目前長按動作的進度 0..1（act 說明是哪一種） */
  hold: number;
  act: number;
  /** 動作附加資料（爬回：重生倒數 ×10；修理：目標編號） */
  aux: number;
  /** 手上的工具（parts.ts toolCode） */
  tool: number;
}

export interface SnapCar {
  px: number; py: number; pz: number;
  qx: number; qy: number; qz: number; qw: number;
  vx: number; vy: number; vz: number;
  wx: number; wy: number; wz: number;
  s: number;
  steer: number;
  hp: number;
  gLat: number;
  gLong: number;
  flags: number;
  comp: number[];
  spin: number[];
  /** 零件、故障、工具（Phase 2） */
  parts: CarParts;
}

export interface Snapshot {
  tick: number;
  ack: number;
  phase: number;
  car: SnapCar;
  players: SnapPlayer[];
  playerCount: number;
  // ── Phase 3、4 ──
  drone: SnapDrone;
  /** 崩塌線落後車子的距離 (m)；65535 = 沒有崩塌線 */
  collapseGap: number;
  /** 只給收件人自己：內鬼技能剩餘冷卻秒數（車組員一律 0） */
  skillCd: number;
  /** 只給收件人自己：剪繩剩餘冷卻秒數 */
  cutCd: number;
}

export const MAX_SNAP_PLAYERS = 8;

export function makeSnapshot(): Snapshot {
  const players: SnapPlayer[] = [];
  for (let i = 0; i < MAX_SNAP_PLAYERS; i++) players.push({ id: 0, flags: 0, layer: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, hold: 0, act: 0, aux: 0, tool: 0 });
  return {
    tick: 0, ack: 0, phase: 0,
    car: {
      px: 0, py: 0, pz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
      s: 0, steer: 0, hp: 100, gLat: 0, gLong: 0, flags: 0, comp: [0, 0, 0, 0], spin: [0, 0, 0, 0], parts: makeCarParts(),
    },
    players,
    playerCount: 0,
    drone: { state: 0, x: 0, y: 0, z: 0, timer: 0, hits: 0 },
    collapseGap: 65535,
    skillCd: 0,
    cutCd: 0,
  };
}

export function snapCarFromVehicle(out: SnapCar, v: VehicleState, flags: number): SnapCar {
  out.px = v.px; out.py = v.py; out.pz = v.pz;
  out.qx = v.qx; out.qy = v.qy; out.qz = v.qz; out.qw = v.qw;
  out.vx = v.vx; out.vy = v.vy; out.vz = v.vz;
  out.wx = v.wx; out.wy = v.wy; out.wz = v.wz;
  out.s = v.s; out.steer = v.steer; out.hp = v.hp; out.gLat = v.gLat; out.gLong = v.gLong;
  out.flags = flags;
  for (let i = 0; i < 4; i++) { out.comp[i] = v.comp[i]; out.spin[i] = v.spin[i]; }
  return out;
}

const HEADER_BYTES = 1 + 4 + 4 + 1;
/** 車輛：位置、姿態、速度、角速度、弧長、轉向、HP、G 值、旗標、懸吊、輪轉＋零件（熱度、氮氣、4 輪、引擎、車體、修補包、讓位請求、6 件工具） */
const PARTS_BYTES = 1 + 1 + 4 + 1 + 1 + 1 + 1 + TOOL_IDS.length * 7;
const CAR_BYTES = 12 + 8 + 12 + 12 + 4 + 1 + 1 + 1 + 1 + 1 + 8 + 8 + PARTS_BYTES;
const PLAYER_BYTES = 1 + 1 + 1 + 6 + 2 + 2 + 1 + 1 + 1 + 1;
/** 無人機 9、崩塌線 2、技能冷卻 1、剪繩冷卻 1 */
const EXTRA_BYTES = 9 + 2 + 1 + 1;

export function snapshotSize(playerCount: number): number {
  return HEADER_BYTES + CAR_BYTES + EXTRA_BYTES + 1 + playerCount * PLAYER_BYTES;
}

const COMP_SCALE = 65535 / 0.6;

/** 寫入快照，回傳實際長度。out 可重複使用 */
export function encodeSnapshot(s: Snapshot, out: Uint8Array): number {
  const size = snapshotSize(s.playerCount);
  if (out.byteLength < size) throw new Error('snapshot buffer too small');
  const dv = new DataView(out.buffer, out.byteOffset, size);
  let o = 0;
  dv.setUint8(o, BIN_SNAPSHOT); o += 1;
  dv.setUint32(o, s.tick >>> 0, true); o += 4;
  dv.setUint32(o, s.ack >>> 0, true); o += 4;
  dv.setUint8(o, s.phase); o += 1;
  const c = s.car;
  dv.setFloat32(o, c.px, true); o += 4;
  dv.setFloat32(o, c.py, true); o += 4;
  dv.setFloat32(o, c.pz, true); o += 4;
  dv.setInt16(o, clampInt(c.qx * 32767, -32767, 32767), true); o += 2;
  dv.setInt16(o, clampInt(c.qy * 32767, -32767, 32767), true); o += 2;
  dv.setInt16(o, clampInt(c.qz * 32767, -32767, 32767), true); o += 2;
  dv.setInt16(o, clampInt(c.qw * 32767, -32767, 32767), true); o += 2;
  dv.setFloat32(o, c.vx, true); o += 4;
  dv.setFloat32(o, c.vy, true); o += 4;
  dv.setFloat32(o, c.vz, true); o += 4;
  dv.setFloat32(o, c.wx, true); o += 4;
  dv.setFloat32(o, c.wy, true); o += 4;
  dv.setFloat32(o, c.wz, true); o += 4;
  dv.setFloat32(o, c.s, true); o += 4;
  dv.setInt8(o, clampInt(c.steer * 127, -127, 127)); o += 1;
  dv.setUint8(o, clampInt(c.hp, 0, 255)); o += 1;
  dv.setInt8(o, clampInt(c.gLat * 50, -127, 127)); o += 1;
  dv.setInt8(o, clampInt(c.gLong * 50, -127, 127)); o += 1;
  dv.setUint8(o, c.flags & 0xff); o += 1;
  for (let i = 0; i < 4; i++) { dv.setUint16(o, clampInt(c.comp[i] * COMP_SCALE, 0, 65535), true); o += 2; }
  for (let i = 0; i < 4; i++) { dv.setUint16(o, yawToU16(c.spin[i]), true); o += 2; }
  const pt = c.parts;
  dv.setUint8(o, clampInt(pt.heat * 255, 0, 255)); o += 1;
  dv.setUint8(o, (pt.nitro & 0x0f) | (pt.nitroActive ? 0x80 : 0)); o += 1;
  for (let i = 0; i < 4; i++) { dv.setUint8(o, pt.wheels[i] & 0xff); o += 1; }
  dv.setUint8(o, pt.engine & 0xff); o += 1;
  dv.setUint8(o, pt.body & 0xff); o += 1;
  dv.setUint8(o, pt.kits & 0xff); o += 1;
  dv.setUint8(o, pt.seatReq & 0xff); o += 1;
  for (let i = 0; i < TOOL_IDS.length; i++) {
    const tl = pt.tools[i];
    dv.setUint8(o, tl.holder & 0xff); o += 1;
    dv.setInt16(o, clampInt(tl.x * 1000, -32767, 32767), true); o += 2;
    dv.setInt16(o, clampInt(tl.y * 1000, -32767, 32767), true); o += 2;
    dv.setInt16(o, clampInt(tl.z * 1000, -32767, 32767), true); o += 2;
  }
  const d = s.drone;
  dv.setUint8(o, d.state); o += 1;
  dv.setInt16(o, clampInt(d.x * 1000, -32767, 32767), true); o += 2;
  dv.setInt16(o, clampInt(d.y * 1000, -32767, 32767), true); o += 2;
  dv.setInt16(o, clampInt(d.z * 1000, -32767, 32767), true); o += 2;
  dv.setUint8(o, clampInt(d.timer * 10, 0, 255)); o += 1;
  dv.setUint8(o, clampInt(d.hits, 0, 255)); o += 1;
  dv.setUint16(o, clampInt(s.collapseGap, 0, 65535), true); o += 2;
  dv.setUint8(o, clampInt(s.skillCd, 0, 255)); o += 1;
  dv.setUint8(o, clampInt(s.cutCd, 0, 255)); o += 1;
  dv.setUint8(o, s.playerCount); o += 1;
  for (let i = 0; i < s.playerCount; i++) {
    const p = s.players[i];
    dv.setUint8(o, p.id); o += 1;
    dv.setUint8(o, p.flags); o += 1;
    dv.setUint8(o, p.layer); o += 1;
    dv.setInt16(o, clampInt(p.x * 1000, -32767, 32767), true); o += 2;
    dv.setInt16(o, clampInt(p.y * 1000, -32767, 32767), true); o += 2;
    dv.setInt16(o, clampInt(p.z * 1000, -32767, 32767), true); o += 2;
    dv.setUint16(o, yawToU16(p.yaw), true); o += 2;
    dv.setInt16(o, clampInt(p.pitch * 10000, -15000, 15000), true); o += 2;
    dv.setUint8(o, clampInt(p.hold * 255, 0, 255)); o += 1;
    dv.setUint8(o, p.act & 0xff); o += 1;
    dv.setUint8(o, clampInt(p.aux, 0, 255)); o += 1;
    dv.setUint8(o, p.tool & 0xff); o += 1;
  }
  return o;
}

/** 解碼到預先配置的 out，格式錯誤回傳 false */
export function decodeSnapshot(buf: Uint8Array, out: Snapshot): boolean {
  if (buf.byteLength < HEADER_BYTES + CAR_BYTES + EXTRA_BYTES + 1) return false;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 0;
  if (dv.getUint8(o) !== BIN_SNAPSHOT) return false;
  o += 1;
  out.tick = dv.getUint32(o, true); o += 4;
  out.ack = dv.getUint32(o, true); o += 4;
  out.phase = dv.getUint8(o); o += 1;
  const c = out.car;
  c.px = dv.getFloat32(o, true); o += 4;
  c.py = dv.getFloat32(o, true); o += 4;
  c.pz = dv.getFloat32(o, true); o += 4;
  c.qx = dv.getInt16(o, true) / 32767; o += 2;
  c.qy = dv.getInt16(o, true) / 32767; o += 2;
  c.qz = dv.getInt16(o, true) / 32767; o += 2;
  c.qw = dv.getInt16(o, true) / 32767; o += 2;
  const ql = Math.hypot(c.qx, c.qy, c.qz, c.qw) || 1;
  c.qx /= ql; c.qy /= ql; c.qz /= ql; c.qw /= ql;
  c.vx = dv.getFloat32(o, true); o += 4;
  c.vy = dv.getFloat32(o, true); o += 4;
  c.vz = dv.getFloat32(o, true); o += 4;
  c.wx = dv.getFloat32(o, true); o += 4;
  c.wy = dv.getFloat32(o, true); o += 4;
  c.wz = dv.getFloat32(o, true); o += 4;
  c.s = dv.getFloat32(o, true); o += 4;
  c.steer = dv.getInt8(o) / 127; o += 1;
  c.hp = dv.getUint8(o); o += 1;
  c.gLat = dv.getInt8(o) / 50; o += 1;
  c.gLong = dv.getInt8(o) / 50; o += 1;
  c.flags = dv.getUint8(o); o += 1;
  for (let i = 0; i < 4; i++) { c.comp[i] = dv.getUint16(o, true) / COMP_SCALE; o += 2; }
  for (let i = 0; i < 4; i++) { c.spin[i] = u16ToYaw(dv.getUint16(o, true)); o += 2; }
  const pt = c.parts;
  pt.heat = dv.getUint8(o) / 255; o += 1;
  const nb = dv.getUint8(o); o += 1;
  pt.nitro = nb & 0x0f;
  pt.nitroActive = (nb & 0x80) !== 0;
  for (let i = 0; i < 4; i++) { pt.wheels[i] = dv.getUint8(o); o += 1; }
  pt.engine = dv.getUint8(o); o += 1;
  pt.body = dv.getUint8(o); o += 1;
  pt.kits = dv.getUint8(o); o += 1;
  pt.seatReq = dv.getUint8(o); o += 1;
  for (let i = 0; i < TOOL_IDS.length; i++) {
    const tl = pt.tools[i];
    tl.holder = dv.getUint8(o); o += 1;
    tl.x = dv.getInt16(o, true) / 1000; o += 2;
    tl.y = dv.getInt16(o, true) / 1000; o += 2;
    tl.z = dv.getInt16(o, true) / 1000; o += 2;
  }
  const d = out.drone;
  d.state = dv.getUint8(o); o += 1;
  d.x = dv.getInt16(o, true) / 1000; o += 2;
  d.y = dv.getInt16(o, true) / 1000; o += 2;
  d.z = dv.getInt16(o, true) / 1000; o += 2;
  d.timer = dv.getUint8(o) / 10; o += 1;
  d.hits = dv.getUint8(o); o += 1;
  out.collapseGap = dv.getUint16(o, true); o += 2;
  out.skillCd = dv.getUint8(o); o += 1;
  out.cutCd = dv.getUint8(o); o += 1;
  const n = dv.getUint8(o); o += 1;
  if (n > MAX_SNAP_PLAYERS || buf.byteLength < o + n * PLAYER_BYTES) return false;
  out.playerCount = n;
  for (let i = 0; i < n; i++) {
    const p = out.players[i];
    p.id = dv.getUint8(o); o += 1;
    p.flags = dv.getUint8(o); o += 1;
    p.layer = dv.getUint8(o); o += 1;
    p.x = dv.getInt16(o, true) / 1000; o += 2;
    p.y = dv.getInt16(o, true) / 1000; o += 2;
    p.z = dv.getInt16(o, true) / 1000; o += 2;
    p.yaw = u16ToYaw(dv.getUint16(o, true)); o += 2;
    p.pitch = dv.getInt16(o, true) / 10000; o += 2;
    p.hold = dv.getUint8(o) / 255; o += 1;
    p.act = dv.getUint8(o); o += 1;
    p.aux = dv.getUint8(o); o += 1;
    p.tool = dv.getUint8(o); o += 1;
  }
  return true;
}

export function copySnapshot(dst: Snapshot, src: Snapshot): Snapshot {
  dst.tick = src.tick; dst.ack = src.ack; dst.phase = src.phase;
  const a = dst.car, b = src.car;
  a.px = b.px; a.py = b.py; a.pz = b.pz; a.qx = b.qx; a.qy = b.qy; a.qz = b.qz; a.qw = b.qw;
  a.vx = b.vx; a.vy = b.vy; a.vz = b.vz; a.wx = b.wx; a.wy = b.wy; a.wz = b.wz;
  a.s = b.s; a.steer = b.steer; a.hp = b.hp; a.gLat = b.gLat; a.gLong = b.gLong; a.flags = b.flags;
  for (let i = 0; i < 4; i++) { a.comp[i] = b.comp[i]; a.spin[i] = b.spin[i]; }
  copyCarParts(a.parts, b.parts);
  const da = dst.drone, db = src.drone;
  da.state = db.state; da.x = db.x; da.y = db.y; da.z = db.z; da.timer = db.timer; da.hits = db.hits;
  dst.collapseGap = src.collapseGap;
  dst.skillCd = src.skillCd;
  dst.cutCd = src.cutCd;
  dst.playerCount = src.playerCount;
  for (let i = 0; i < src.playerCount; i++) {
    const p = dst.players[i], q = src.players[i];
    p.id = q.id; p.flags = q.flags; p.layer = q.layer; p.x = q.x; p.y = q.y; p.z = q.z;
    p.yaw = q.yaw; p.pitch = q.pitch; p.hold = q.hold; p.act = q.act; p.aux = q.aux; p.tool = q.tool;
  }
  return dst;
}
