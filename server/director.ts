/**
 * AI 導演（Phase 4，規格第 11 節）：道路陷阱、無人機、崩塌線。取代 Phase 2 的隨機機械故障（D-038）。
 * 全部由伺服器判定。陷阱位置由種子決定（客戶端畫得出來），無人機時機用房間亂數。
 */
import { NET, SIM_DT, TRAPS, DRONE, COLLAPSE, KMH } from '../shared/config.ts';
import { generateTraps, onTrap } from '../shared/traps.ts';
import type { Trap } from '../shared/traps.ts';
import { WHEELS, CAR } from '../shared/carLayout.ts';
import { DRONE_STATE } from '../shared/protocol.ts';
import type { FaultId } from '../shared/parts.ts';
import { startFault } from './carSystems.ts';
import type { Room, RoomPlayer } from './room.ts';
import type { PlayerMotion } from '../shared/player.ts';
import { PLAYER } from '../shared/config.ts';

const HZ = NET.SIM_HZ;

export interface Drone {
  state: number;
  x: number; y: number; z: number;
  /** 目前狀態剩餘 tick */
  ticks: number;
  hits: number;
  /** 下一次自動出現的 tick */
  nextAt: number;
  /** 起飛點（飛近動畫用） */
  fromX: number;
}

export interface Director {
  traps: Trap[];
  trapDone: boolean[];
  drone: Drone;
  /** 崩塌線弧長；NaN = 這一局沒有崩塌線 */
  collapseS: number;
  collapseWarnAt: number;
  /** 這一局有沒有無人機與崩塌線（正式比賽、非直線測試路） */
  hazards: boolean;
}

export function makeDirector(): Director {
  return {
    traps: [], trapDone: [],
    drone: { state: 0, x: 0, y: 0, z: 0, ticks: 0, hits: 0, nextAt: 0, fromX: 0 },
    collapseS: NaN, collapseWarnAt: 0, hazards: false,
  };
}

export function resetDirector(room: Room): void {
  const d = room.director;
  d.traps = room.road ? generateTraps(room.road) : [];
  d.trapDone = d.traps.map(() => false);
  d.hazards = !room.straightRoad && !room.tutorial;
  d.drone = { state: 0, x: 0, y: 0, z: 0, ticks: 0, hits: 0, nextAt: room.raceTick + Math.round(DRONE.FIRST_SEC * HZ), fromX: 0 };
  d.collapseS = d.hazards ? COLLAPSE.START_S : NaN;
  d.collapseWarnAt = 0;
}

const SIDE_FAULTS: FaultId[] = ['hood', 'battery', 'loose', 'leak', 'mud'];

function wheelOn(left: boolean, front: boolean): number {
  return WHEELS.findIndex((w) => (w.x < 0) === left && w.front === front);
}

function hitTrap(room: Room, t: Trap): void {
  const v = room.vehicle!;
  const left = t.lateral < v.lateral;
  switch (t.kind) {
    case 'spikes':
      startFault(room, v.speed * 3.6 > 70 ? 'flat' : 'leak', wheelOn(left, true), 'trap');
      startFault(room, 'leak', wheelOn(left, false), 'trap');
      break;
    case 'oil':
      v.wy += (room.rng() < 0.5 ? -1 : 1) * TRAPS.OIL_YAW_KICK;
      break;
    case 'mud':
      startFault(room, 'mud', 0, 'trap');
      break;
    case 'pothole':
      startFault(room, 'susp', wheelOn(left, room.rng() < 0.5), 'trap');
      v.hp = Math.max(0, v.hp - TRAPS.POTHOLE_DAMAGE);
      room.broadcast({ t: 'evt', e: 'impact', side: left ? -1 : 1, speed: 5, damage: TRAPS.POTHOLE_DAMAGE });
      break;
  }
  room.log(`room ${room.code}: trap ${t.kind} at ${t.s.toFixed(0)}m`);
  room.broadcast({ t: 'evt', e: 'trap', kind: t.kind });
}

/** 叫出無人機（自動或內鬼呼叫）；已經有一台時回傳 false */
export function spawnDrone(room: Room, cause: string): boolean {
  const dr = room.director.drone;
  if (dr.state !== DRONE_STATE.NONE) return false;
  dr.state = DRONE_STATE.APPROACH;
  dr.ticks = Math.round(DRONE.APPROACH_SEC * HZ);
  dr.hits = 0;
  dr.fromX = room.rng() < 0.5 ? -10 : 10;
  dr.x = dr.fromX; dr.y = 10; dr.z = -30;
  room.log(`room ${room.code}: drone incoming (${cause})`);
  room.broadcast({ t: 'evt', e: 'drone', state: 'incoming' });
  return true;
}

function scheduleDrone(room: Room): void {
  const dr = room.director.drone;
  dr.nextAt = room.tick + Math.round((DRONE.INTERVAL_MIN_SEC + room.rng() * (DRONE.INTERVAL_MAX_SEC - DRONE.INTERVAL_MIN_SEC)) * HZ);
}

/** 玩家按下互動鍵：站在車頂、靠近無人機、往上看就能打它。回傳 true 表示這一下打到了 */
export function trySwat(room: Room, p: RoomPlayer, m: PlayerMotion): boolean {
  const dr = room.director.drone;
  if (dr.state !== DRONE_STATE.HOVER && dr.state !== DRONE_STATE.APPROACH) return false;
  if (m.y < CAR.roofY - 0.5 || m.pitch < 0.2) return false;
  const eyeY = m.y + (m.crouch ? PLAYER.CROUCH_EYE_HEIGHT : PLAYER.EYE_HEIGHT);
  if (Math.hypot(dr.x - m.x, dr.y - eyeY, dr.z - m.z) > DRONE.SWAT_RANGE) return false;
  dr.hits++;
  if (dr.hits >= DRONE.SWAT_HITS) {
    dr.state = DRONE_STATE.FALLING;
    dr.ticks = Math.round(DRONE.FALL_SEC * HZ);
    room.log(`room ${room.code}: ${p.name} downed the drone`);
    room.broadcast({ t: 'evt', e: 'drone', state: 'down', by: p.id });
    scheduleDrone(room);
  }
  return true;
}

function tickDrone(room: Room): void {
  const d = room.director;
  const dr = d.drone;
  const v = room.vehicle!;
  if (dr.state === DRONE_STATE.NONE) {
    if (d.hazards && room.tick >= dr.nextAt) { spawnDrone(room, 'director'); }
    return;
  }
  dr.ticks--;
  if (dr.state === DRONE_STATE.APPROACH) {
    const total = Math.round(DRONE.APPROACH_SEC * HZ);
    const k = 1 - Math.max(0, dr.ticks) / total;
    const e = k * k * (3 - 2 * k);
    dr.x = dr.fromX + (DRONE.HOVER_X - dr.fromX) * e;
    dr.y = 10 + (DRONE.HOVER_Y - 10) * e;
    dr.z = -30 + (DRONE.HOVER_Z + 30) * e;
    if (dr.ticks <= 0) { dr.state = DRONE_STATE.HOVER; dr.ticks = Math.round(DRONE.HOVER_SEC * HZ); }
  } else if (dr.state === DRONE_STATE.HOVER) {
    dr.x = DRONE.HOVER_X + Math.sin(room.tick * 0.07) * 0.6;
    dr.y = DRONE.HOVER_Y + Math.sin(room.tick * 0.19) * 0.15;
    dr.z = DRONE.HOVER_Z + Math.cos(room.tick * 0.05) * 0.5;
    if (dr.ticks <= 0) {
      // 炸彈：扣血＋隨機故障
      v.hp = Math.max(0, v.hp - DRONE.BOMB_DAMAGE);
      for (let tries = 0; tries < 5; tries++) {
        const f = SIDE_FAULTS[Math.floor(room.rng() * SIDE_FAULTS.length)];
        if (startFault(room, f, Math.floor(room.rng() * 4), 'drone')) break;
      }
      room.log(`room ${room.code}: drone bomb`);
      room.broadcast({ t: 'evt', e: 'drone', state: 'bomb' });
      room.broadcast({ t: 'evt', e: 'impact', side: 0, speed: 7, damage: DRONE.BOMB_DAMAGE });
      dr.state = DRONE_STATE.NONE;
      scheduleDrone(room);
    }
  } else if (dr.state === DRONE_STATE.FALLING) {
    dr.y -= 6 * SIM_DT;
    dr.z += 9 * SIM_DT;
    dr.x += (dr.x < 0 ? -2 : 2) * SIM_DT;
    if (dr.ticks <= 0) dr.state = DRONE_STATE.NONE;
  }
}

function tickCollapse(room: Room): void {
  const d = room.director;
  if (Number.isNaN(d.collapseS)) return;
  const v = room.vehicle!;
  const t = (room.tick - room.raceTick) / HZ;
  const k = Math.min(1, t / COLLAPSE.RAMP_SEC);
  const speed = (COLLAPSE.SPEED_START_KMH + (COLLAPSE.SPEED_END_KMH - COLLAPSE.SPEED_START_KMH) * k) * KMH;
  d.collapseS = Math.max(d.collapseS + speed * SIM_DT, v.s - COLLAPSE.MAX_GAP);
  if (d.collapseS >= v.s - 1) {
    d.collapseS = v.s - 1;
    v.hp = Math.max(0, v.hp - COLLAPSE.HP_PER_SEC * SIM_DT);
    if (room.tick >= d.collapseWarnAt) {
      d.collapseWarnAt = room.tick + 5 * HZ;
      room.broadcast({ t: 'evt', e: 'collapse' });
    }
  }
}

/** 每 tick（比賽進行中） */
export function tickDirector(room: Room): void {
  const d = room.director;
  const v = room.vehicle!;
  for (let i = 0; i < d.traps.length; i++) {
    if (d.trapDone[i]) continue;
    const t = d.traps[i];
    if (t.s > v.s + 2) break;
    if (onTrap(t, v.s, v.lateral)) { d.trapDone[i] = true; hitTrap(room, t); }
    else if (v.s > t.s + TRAPS.LENGTH + 1) d.trapDone[i] = true;
  }
  tickDrone(room);
  tickCollapse(room);
}

/** 崩塌線落後車子的距離（快照用） */
export function collapseGap(room: Room): number {
  const d = room.director;
  if (Number.isNaN(d.collapseS) || !room.vehicle) return 65535;
  return Math.max(0, Math.min(65534, Math.round(room.vehicle.s - d.collapseS)));
}
