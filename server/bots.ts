/**
 * AI 隊友（D-044）：讓 2 人也能玩。伺服器端的假玩家，一律是車組員。
 * - 開車：沒人開時坐上駕駛座，預瞄道路中心線、閃陷阱、彎道減速；真人請求讓位就讓。
 * - 修車：看到故障後走過去修（反應比人慢、要花修理時間），一次修一個。
 * - 救人：隊友被甩飛（繩子沒斷）就去車尾拉回來。
 * - 打無人機：爬上車頂打，有一定機率失手。
 * - 投票：只用看得到的資訊——剪繩時誰在車尾、誰在修沒有故障的零件——累積可疑分數，最高的才投，不夠就跳過。
 * AI 的動作都透過房間公開的方法進行，不會偷看身分。
 */
import { BOT, NET, SIM_DT, DRONE, TETHER, ROAD, KMH } from '../shared/config.ts';
import { roadSample, makeRoadPoint } from '../shared/road.ts';
import { TARGETS, targetFault, FAULT_SPEC } from '../shared/parts.ts';
import type { Target, FaultId } from '../shared/parts.ts';
import { ACT, BTN, DRONE_STATE, makeInputFrame } from '../shared/protocol.ts';
import { placeOnCar } from '../shared/player.ts';
import { CAR, LAYER_EXTERIOR } from '../shared/carLayout.ts';
import { TRAPS } from '../shared/config.ts';
import type { Room, RoomPlayer } from './room.ts';

const HZ = NET.SIM_HZ;
const pt = makeRoadPoint();

export interface BotBrain {
  /** 目前任務 */
  task: { kind: 'repair'; target: Target; fault: FaultId; ticks: number; total: number } | { kind: 'rescue'; victim: number; ticks: number } | { kind: 'swat'; ticks: number } | null;
  /** 看到故障的時間（反應延遲） */
  seenAt: Map<string, number>;
  /** 可疑分數（玩家 id → 分數） */
  suspicion: Map<number, number>;
  seq: number;
  /** 已投過的投票 */
  votedMeeting: number;
  /** 這一 tick 要顯示的動作（處理完輸入後才套用） */
  show: { act: number; prog: number; aux: number } | null;
}

export function makeBrain(): BotBrain {
  return { task: null, seenAt: new Map(), suspicion: new Map(), seq: 0, votedMeeting: -1, show: null };
}

function frame(b: BotBrain, buttons = 0) {
  const f = makeInputFrame();
  f.seq = ++b.seq;
  f.buttons = buttons;
  return f;
}

/** 開車：回傳油門、煞車、方向盤 */
export function botDrive(room: Room): { throttle: number; brake: number; steer: number } {
  const v = room.vehicle!;
  const road = room.road!;
  // 閃陷阱：前方 60 m 內有陷阱，就把目標橫向位置移到比較寬的那一邊
  let targetLat = 0;
  for (const t of room.director.traps) {
    if (t.s + TRAPS.LENGTH < v.s) continue;
    if (t.s > v.s + 60) break;
    const leftGap = t.lateral - t.halfWidth + ROAD.HALF_WIDTH;
    const rightGap = ROAD.HALF_WIDTH - (t.lateral + t.halfWidth);
    targetLat = rightGap > leftGap ? t.lateral + t.halfWidth + rightGap / 2 : t.lateral - t.halfWidth - leftGap / 2;
    break;
  }
  const look = Math.max(BOT.LOOKAHEAD_MIN, Math.abs(v.speed) * BOT.LOOKAHEAD_SEC);
  roadSample(road, v.s + look, pt);
  const tx = pt.x + pt.rx * targetLat, tz = pt.z + pt.rz * targetLat;
  const fx = -2 * (v.qx * v.qz + v.qw * v.qy), fz = -(1 - 2 * (v.qx * v.qx + v.qy * v.qy));
  const fl = Math.hypot(fx, fz) || 1;
  const dx = tx - v.px, dz = tz - v.pz;
  const ahead = (dx * fx + dz * fz) / fl;
  const right = (dx * -fz + dz * fx) / fl;
  const angle = Math.atan2(right, ahead);
  const steer = Math.max(-1, Math.min(1, angle * 2.2));
  // 彎道減速：看前方 25～80 m 的方向變化
  roadSample(road, v.s + 25, pt);
  const h1 = pt.heading;
  roadSample(road, v.s + 80, pt);
  let dh = Math.abs(pt.heading - h1);
  if (dh > Math.PI) dh = Math.PI * 2 - dh;
  const target = Math.max(45, BOT.MAX_KMH - dh * 90) * KMH;
  const sp = v.speed;
  let throttle = sp < target ? 1 : 0;
  let brake = sp > target + 3 ? Math.min(1, (sp - target) / 6) : 0;
  if (Math.abs(steer) > 0.85 && sp > 18) throttle = 0.4;
  if (sp < -0.5) { throttle = 1; brake = 0; }
  return { throttle, brake, steer };
}

function faultList(room: Room): { target: Target; fault: FaultId }[] {
  const out: { target: Target; fault: FaultId }[] = [];
  for (const t of TARGETS) {
    const f = targetFault(t, room.parts);
    if (f) out.push({ target: t, fault: f });
  }
  return out;
}

/** 其他 AI 已經在處理的故障 */
function claimed(room: Room, me: RoomPlayer, t: Target): boolean {
  return room.players.some((o) => o !== me && o.brain?.task?.kind === 'repair' && o.brain.task.target === t);
}

/** 每 tick：替每個 AI 產生一筆輸入，並推進它的任務 */
export function tickBots(room: Room): void {
  for (const p of room.players) {
    if (!p.brain) continue;
    const b = p.brain;
    b.show = null;
    if (room.phase !== 'race' && room.phase !== 'countdown') { room.enqueueBot(p, frame(b)); continue; }
    if (p.tethered) {
      // 被甩飛：每 0.25 秒按一次爬回
      room.enqueueBot(p, frame(b, room.tick % 8 === 0 ? BTN.CLIMB : 0));
      continue;
    }
    if (room.phase === 'race') think(room, p, b);
    // 開車
    if (p.motion.seated) {
      const f = frame(b);
      const d = botDrive(room);
      f.throttle = d.throttle; f.brake = d.brake; f.steer = d.steer;
      room.enqueueBot(p, f);
      continue;
    }
    // 站著：抓穩（不會被甩飛）
    room.enqueueBot(p, frame(b, b.task ? 0 : BTN.GRIP));
  }
}

function think(room: Room, p: RoomPlayer, b: BotBrain): void {
  const humansDriving = room.players.some((o) => !o.brain && o.motion.seated);
  // 投票
  if (room.meeting && b.votedMeeting !== room.meeting.endsTick) {
    b.votedMeeting = room.meeting.endsTick;
    let best = 0, bestScore = 0;
    for (const [id, s] of b.suspicion) {
      if (id !== p.id && s > bestScore && room.players.some((o) => o.id === id)) { best = id; bestScore = s; }
    }
    room.castVote(p, bestScore >= BOT.VOTE_MIN_SUSPICION ? best : 0);
  }
  // 真人請求讓位 → 讓
  if (p.motion.seated) {
    const req = room.parts.seatReq ? room.players.find((o) => o.id === room.parts.seatReq) : undefined;
    if (req && !req.brain) room.botLeaveSeat(p, req);
    return;
  }
  // 觀察：誰在修沒有故障的零件（內鬼破壞偽裝成修理）
  for (const o of room.players) {
    if (o === p || o.brain) continue;
    if (o.act === ACT.REPAIR || o.act === ACT.SABOTAGE) {
      const t = TARGETS[o.actAux];
      if (t && !targetFault(t, room.parts) && room.tick % HZ === 0) bump(b, o.id, 1);
    }
  }
  const task = b.task;
  if (task) { runTask(room, p, b); return; }
  // 沒人開車：第一個 AI 去開
  if (!room.driverId && !humansDriving && room.players.filter((o) => o.brain && !o.tethered)[0] === p) {
    room.botSeat(p);
    return;
  }
  // 救人
  const victim = room.players.find((o) => o.tethered && !o.ropeCut && o !== p);
  if (victim && !room.players.some((o) => o.brain?.task?.kind === 'rescue')) {
    b.task = { kind: 'rescue', victim: victim.id, ticks: 0 };
    return;
  }
  // 打無人機
  const dr = room.director.drone;
  if (dr.state === DRONE_STATE.HOVER && !room.players.some((o) => o.brain?.task?.kind === 'swat')) {
    b.task = { kind: 'swat', ticks: 0 };
    return;
  }
  // 修理：看到故障過 REACT_SEC 才動
  for (const { target, fault } of faultList(room)) {
    const key = `${TARGETS.indexOf(target)}:${fault}`;
    if (!b.seenAt.has(key)) b.seenAt.set(key, room.tick);
    if (room.tick - b.seenAt.get(key)! < BOT.REACT_SEC * HZ || claimed(room, p, target)) continue;
    const total = Math.round((BOT.WALK_SEC + FAULT_SPEC[fault].repairSec * BOT.REPAIR_FACTOR) * HZ);
    b.task = { kind: 'repair', target, fault, ticks: 0, total };
    return;
  }
  // 沒事做：回後座
  if (Math.hypot(p.motion.x - 0.35, p.motion.z - 0.85) > 0.5 && p.motion.y < CAR.roofY - 0.5) placeOnCar(p.motion, 0.35, 0.85);
  else if (p.motion.y >= CAR.roofY - 0.5) placeOnCar(p.motion, 0.35, 0.85);
}

function runTask(room: Room, p: RoomPlayer, b: BotBrain): void {
  const task = b.task!;
  task.ticks++;
  if (task.kind === 'repair') {
    // 故障已經被別人修好
    if (targetFault(task.target, room.parts) !== task.fault) { b.task = null; return; }
    const walk = BOT.WALK_SEC * HZ;
    if (task.ticks === Math.round(walk)) placeOnCar(p.motion, task.target.x * 0.7, task.target.z + (task.target.z < 0 ? 0.6 : -0.6));
    if (task.ticks > walk) b.show = { act: ACT.REPAIR, prog: (task.ticks - walk) / (task.total - walk), aux: TARGETS.indexOf(task.target) };
    if (task.ticks >= task.total) { room.botFix(p, task.target, task.fault); b.task = null; }
  } else if (task.kind === 'rescue') {
    const v = room.players.find((o) => o.id === task.victim);
    if (!v || !v.tethered || v.ropeCut) { b.task = null; return; }
    const delay = BOT.RESCUE_SEC * HZ;
    if (task.ticks === Math.round(delay)) placeOnCar(p.motion, 0.3, TETHER.RESCUE_MIN_Z + 0.2);
    if (task.ticks > delay) b.show = { act: ACT.RESCUE, prog: (task.ticks - delay) / (TETHER.RESCUE_HOLD_SEC * HZ), aux: v.id };
    if (task.ticks >= delay + TETHER.RESCUE_HOLD_SEC * HZ) { room.botRescue(p, v); b.task = null; }
  } else if (task.kind === 'swat') {
    const dr = room.director.drone;
    if (dr.state !== DRONE_STATE.HOVER) { b.task = null; return; }
    const delay = Math.round(BOT.SWAT_SEC * HZ);
    if (task.ticks === delay) {
      // 爬上車頂
      const m = p.motion;
      m.layer = LAYER_EXTERIOR; m.x = 0; m.y = CAR.roofY; m.z = 0.4; m.crouch = false;
    }
    if (task.ticks > delay && (task.ticks - delay) % Math.round(0.4 * HZ) === 0) {
      if (room.rng() >= BOT.SWAT_MISS) room.botSwat(p);
    }
    if (task.ticks > delay + DRONE.HOVER_SEC * HZ) b.task = null;
  }
}

export function bump(b: BotBrain, id: number, n: number): void {
  b.suspicion.set(id, (b.suspicion.get(id) ?? 0) + n);
}

/** 剪繩事件：當時在車尾的人都可疑（AI 看得到大家的位置，跟真人一樣） */
export function botsOnCut(room: Room, victimId: number): void {
  for (const bot of room.players) {
    if (!bot.brain) continue;
    for (const o of room.players) {
      if (o === bot || o.id === victimId || o.tethered) continue;
      if (o.motion.z >= TETHER.RESCUE_MIN_Z - 0.3) bump(bot.brain, o.id, 3);
    }
  }
}

/** 處理完輸入之後：套用 AI 的動作顯示（修理、救援進度條） */
export function botsPost(room: Room): void {
  for (const p of room.players) {
    const s = p.brain?.show;
    if (!s) continue;
    p.act = s.act; p.actProg = Math.max(0, Math.min(1, s.prog)); p.actAux = s.aux;
  }
}

void SIM_DT;
