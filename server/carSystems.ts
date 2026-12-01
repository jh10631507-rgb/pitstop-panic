/**
 * 車輛系統（Phase 2）：引擎熱度、氮氣、故障的發生與惡化、持續扣血、修好零件。
 * 全部由伺服器判定（規格第 13 節：故障結果、修理結果、車體 HP 只能由伺服器判定）。
 */
import { NET, NITRO, HEAT, FAULT, SIM_DT } from '../shared/config.ts';
import {
  TIRE_OK, TIRE_LEAK, TIRE_FLAT, TIRE_LOOSE, WHEEL_SUSP_BROKEN, ENGINE_FIRE, ENGINE_STALL, BODY_HOOD, BODY_MUD, BODY_BATTERY,
  TARGETS, makeCarParts, KITS,
} from '../shared/parts.ts';
import type { FaultId, Target, CarParts } from '../shared/parts.ts';
import { WHEELS } from '../shared/carLayout.ts';
import type { ImpactEvent } from '../shared/vehicle.ts';
import type { Room, RoomPlayer } from './room.ts';

const HZ = NET.SIM_HZ;

/** 每輪的惡化倒數（tick，0 = 沒有） */
export interface FaultTimers {
  leak: number[];
  loose: number[];
  battery: number;
}

export function makeFaultTimers(): FaultTimers {
  return { leak: [0, 0, 0, 0], loose: [0, 0, 0, 0], battery: 0 };
}

/** 比賽開始：零件全新、2 個修補包、3 次氮氣、工具全部在工具箱 */
export function resetCarParts(room: Room): void {
  room.parts = makeCarParts();
  room.parts.kits = KITS.COUNT;
  room.parts.nitro = NITRO.CHARGES;
  room.faultTimers = makeFaultTimers();
  room.nitroTicks = 0;
  room.repairs.clear();
  room.wearAt = room.tick + Math.round(nextWearSec(room) * HZ);
}

function nextWearSec(room: Room): number {
  return FAULT.WEAR_MIN_SEC + room.rng() * (FAULT.WEAR_MAX_SEC - FAULT.WEAR_MIN_SEC);
}

/** 目前是否有這個故障（wheel：車輪編號） */
export function hasFault(parts: CarParts, f: FaultId, wheel = 0): boolean {
  const w = parts.wheels[wheel] ?? 0;
  switch (f) {
    case 'flat': return (w & 7) === TIRE_FLAT;
    case 'leak': return (w & 7) === TIRE_LEAK;
    case 'loose': return (w & 7) === TIRE_LOOSE;
    case 'susp': return (w & WHEEL_SUSP_BROKEN) !== 0;
    case 'fire': return (parts.engine & ENGINE_FIRE) !== 0;
    case 'stall': return (parts.engine & ENGINE_STALL) !== 0;
    case 'hood': return (parts.body & BODY_HOOD) !== 0;
    case 'mud': return (parts.body & BODY_MUD) !== 0;
    case 'battery': return (parts.body & BODY_BATTERY) !== 0;
  }
}

function setTire(parts: CarParts, wheel: number, state: number): void {
  parts.wheels[wheel] = (parts.wheels[wheel] & ~7) | state;
}

/** 觸發故障；已經有同樣的故障（或輪胎已經更嚴重）時回傳 false */
export function startFault(room: Room, f: FaultId, wheel = 0, cause = 'wear'): boolean {
  const parts = room.parts;
  const tire = parts.wheels[wheel] & 7;
  switch (f) {
    case 'flat':
      if (tire === TIRE_FLAT) return false;
      setTire(parts, wheel, TIRE_FLAT);
      room.faultTimers.leak[wheel] = 0;
      room.faultTimers.loose[wheel] = 0;
      break;
    case 'leak':
      if (tire !== TIRE_OK) return false;
      setTire(parts, wheel, TIRE_LEAK);
      room.faultTimers.leak[wheel] = Math.round(FAULT.LEAK_TO_FLAT_SEC * HZ);
      break;
    case 'loose':
      if (tire !== TIRE_OK) return false;
      setTire(parts, wheel, TIRE_LOOSE);
      room.faultTimers.loose[wheel] = Math.round(FAULT.LOOSE_TO_OFF_SEC * HZ);
      break;
    case 'susp':
      if (parts.wheels[wheel] & WHEEL_SUSP_BROKEN) return false;
      parts.wheels[wheel] |= WHEEL_SUSP_BROKEN;
      break;
    case 'fire':
      if (parts.engine & ENGINE_FIRE) return false;
      parts.engine |= ENGINE_FIRE;
      parts.heat = 1;
      break;
    case 'stall':
      if (parts.engine & ENGINE_STALL) return false;
      parts.engine |= ENGINE_STALL;
      break;
    case 'hood':
      if (parts.body & BODY_HOOD) return false;
      parts.body |= BODY_HOOD;
      break;
    case 'mud':
      if (parts.body & BODY_MUD) return false;
      parts.body |= BODY_MUD;
      break;
    case 'battery':
      if (parts.body & BODY_BATTERY) return false;
      parts.body |= BODY_BATTERY;
      room.faultTimers.battery = Math.round(FAULT.BATTERY_TO_STALL_SEC * HZ);
      break;
  }
  const target = targetIndexFor(f, wheel);
  room.log(`room ${room.code}: fault ${f}${isWheelFault(f) ? ` wheel ${wheel}` : ''} (${cause})`);
  room.broadcast({ t: 'evt', e: 'fault', fault: f, target });
  return true;
}

export function isWheelFault(f: FaultId): boolean {
  return f === 'flat' || f === 'leak' || f === 'loose' || f === 'susp';
}

/** 故障對應的互動目標編號（TARGETS 索引） */
export function targetIndexFor(f: FaultId, wheel = 0): number {
  const kind = f === 'flat' || f === 'leak' || f === 'loose' ? 'wheel'
    : f === 'susp' ? 'susp'
      : f === 'fire' || f === 'stall' ? 'engine'
        : f === 'hood' ? 'hood' : f === 'mud' ? 'windshield' : 'battery';
  return TARGETS.findIndex((t) => t.kind === kind && (kind === 'wheel' || kind === 'susp' ? t.index === wheel : true));
}

/** 修好一個故障（伺服器判定修理完成時呼叫） */
export function fixFault(room: Room, target: Target, f: FaultId, by: RoomPlayer): void {
  const parts = room.parts;
  const w = target.index;
  switch (f) {
    case 'flat': case 'leak': case 'loose':
      setTire(parts, w, TIRE_OK);
      room.faultTimers.leak[w] = 0;
      room.faultTimers.loose[w] = 0;
      break;
    case 'susp': parts.wheels[w] &= ~WHEEL_SUSP_BROKEN; break;
    case 'fire': parts.engine &= ~ENGINE_FIRE; parts.heat = Math.min(parts.heat, HEAT.AFTER_FIRE); break;
    case 'stall': parts.engine &= ~ENGINE_STALL; break;
    case 'hood': parts.body &= ~BODY_HOOD; break;
    case 'mud': parts.body &= ~BODY_MUD; break;
    case 'battery': parts.body &= ~BODY_BATTERY; room.faultTimers.battery = 0; break;
  }
  const idx = TARGETS.indexOf(target);
  by.fixes++;
  room.log(`room ${room.code}: ${by.name} fixed ${f}`);
  room.broadcast({ t: 'evt', e: 'fixed', fault: f, target: idx, by: by.id });
}

/** 駕駛按下氮氣 */
export function tryNitro(room: Room): boolean {
  const parts = room.parts;
  if (parts.nitro <= 0 || parts.nitroActive || (parts.engine & ENGINE_STALL)) return false;
  parts.nitro--;
  parts.nitroActive = true;
  room.nitroTicks = Math.round(NITRO.DURATION_SEC * HZ);
  room.broadcast({ t: 'evt', e: 'nitro', left: parts.nitro });
  return true;
}

/** 撞護欄：依撞擊側與速度，機率造成引擎蓋彈開、輪胎鬆動、爆胎 */
export function onImpactFaults(room: Room, imp: ImpactEvent): void {
  if (imp.speed < 4) return;
  // side：-1 左、+1 右；前後依撞擊點，沒有就隨機
  const left = imp.side < 0;
  const front = room.rng() < 0.5;
  const wheel = WHEELS.findIndex((w) => (w.x < 0) === left && w.front === front);
  const k = Math.min(1, imp.speed / 10);
  if (room.rng() < FAULT.IMPACT_HOOD_CHANCE * k) startFault(room, 'hood', 0, 'impact');
  if (room.rng() < FAULT.IMPACT_LOOSE_CHANCE * k) startFault(room, 'loose', wheel, 'impact');
  else if (imp.speed > 8 && room.rng() < FAULT.IMPACT_FLAT_CHANCE) startFault(room, 'flat', wheel, 'impact');
}

const WEAR_POOL: FaultId[] = ['leak', 'loose', 'mud', 'battery', 'susp', 'hood', 'flat'];

/** 每個模擬 tick 呼叫（比賽進行中） */
export function tickCarSystems(room: Room): void {
  const v = room.vehicle!;
  const parts = room.parts;
  const racing = room.phase === 'race';

  // 氮氣
  if (room.nitroTicks > 0) {
    room.nitroTicks--;
    if (room.nitroTicks === 0) parts.nitroActive = false;
  }
  if (parts.engine & ENGINE_STALL) { parts.nitroActive = false; room.nitroTicks = 0; }

  // 引擎熱度
  if (racing) {
    const kmh = v.speed * 3.6;
    const hard = room.control.mode === 'driver' && room.control.throttle > 0.5 && !(parts.engine & ENGINE_STALL);
    if (parts.engine & ENGINE_FIRE) parts.heat = 1;
    else if (parts.nitroActive) parts.heat += HEAT.NITRO_RISE_PER_SEC * SIM_DT;
    else if (hard && kmh >= HEAT.HOT_SPEED_KMH) parts.heat += HEAT.RISE_PER_SEC * SIM_DT;
    else parts.heat -= HEAT.COOL_PER_SEC * SIM_DT;
    parts.heat = Math.max(0, Math.min(1, parts.heat));
    if (parts.heat >= 1 && !(parts.engine & ENGINE_FIRE)) startFault(room, 'fire', 0, 'heat');
  }

  // 持續扣血
  let drain = 0;
  if (parts.engine & ENGINE_FIRE) drain += FAULT.FIRE_HP_PER_SEC;
  for (let i = 0; i < 4; i++) if (parts.wheels[i] & WHEEL_SUSP_BROKEN) drain += FAULT.SUSP_HP_PER_SEC;
  if (drain > 0 && racing) v.hp = Math.max(0, v.hp - drain * SIM_DT);

  // 惡化
  const t = room.faultTimers;
  for (let i = 0; i < 4; i++) {
    if (t.leak[i] > 0 && --t.leak[i] === 0 && (parts.wheels[i] & 7) === TIRE_LEAK) startFault(room, 'flat', i, 'leak');
    if (t.loose[i] > 0 && --t.loose[i] === 0 && (parts.wheels[i] & 7) === TIRE_LOOSE) {
      // 車輪脫落：等同爆胎＋撞擊傷害
      setTire(parts, i, TIRE_OK);
      startFault(room, 'flat', i, 'wheel-off');
      v.hp = Math.max(0, v.hp - FAULT.LOOSE_OFF_DAMAGE);
      room.broadcast({ t: 'evt', e: 'impact', side: WHEELS[i].x < 0 ? -1 : 1, speed: 6, damage: FAULT.LOOSE_OFF_DAMAGE });
    }
  }
  if (t.battery > 0 && --t.battery === 0 && (parts.body & BODY_BATTERY)) startFault(room, 'stall', 0, 'battery');

  // Phase 2 暫代：隨機機械故障（D-032）。Phase 4 起由 AI 導演（director.ts）取代，預設關閉（D-038）
  if (FAULT.WEAR_ENABLED && racing && !room.straightRoad && room.tick >= room.wearAt) {
    room.wearAt = room.tick + Math.round(nextWearSec(room) * HZ);
    for (let tries = 0; tries < 6; tries++) {
      const f = WEAR_POOL[Math.floor(room.rng() * WEAR_POOL.length)];
      const wheel = Math.floor(room.rng() * 4);
      if (startFault(room, f, wheel, 'wear')) break;
    }
  }
}
