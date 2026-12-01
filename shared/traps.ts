/**
 * 道路陷阱（Phase 4）：由比賽種子決定位置，伺服器判定，客戶端畫在路面上。
 * 直線測試路不放陷阱（自動化測試需要穩定的車速）。
 */
import { TRAPS, RACE } from './config.ts';
import { createRng } from './rng.ts';
import type { Road } from './road.ts';

export const TRAP_KINDS = ['spikes', 'oil', 'mud', 'pothole'] as const;
export type TrapKind = typeof TRAP_KINDS[number];

export interface Trap {
  kind: TrapKind;
  /** 起點弧長 */
  s: number;
  /** 中心橫向偏移（> 0 = 右側） */
  lateral: number;
  halfWidth: number;
}

export function generateTraps(road: Road): Trap[] {
  const out: Trap[] = [];
  if (road.straight) return out;
  const rng = createRng((road.seed ^ 0x7a3c51) >>> 0);
  let s = TRAPS.FIRST_S;
  const limit = RACE.FINISH_DISTANCE - TRAPS.FINISH_CLEAR;
  const half = road.halfWidth;
  while (s < limit) {
    const kind = rng.pickWeighted(TRAP_KINDS, [3, 2, 2, 2]);
    const halfWidth = rng.range(TRAPS.HALF_WIDTH_MIN, TRAPS.HALF_WIDTH_MAX);
    // 永遠留一條至少 2.6 m 的空隙讓車閃過
    const maxLat = half - halfWidth - 0.4;
    const lateral = rng.range(-maxLat, maxLat);
    out.push({ kind, s, lateral, halfWidth });
    s += rng.range(TRAPS.GAP_MIN, TRAPS.GAP_MAX);
  }
  return out;
}

/** 車輛（弧長 s、橫向 lateral）是否壓到陷阱 */
export function onTrap(t: Trap, s: number, lateral: number): boolean {
  return s >= t.s && s <= t.s + TRAPS.LENGTH && Math.abs(lateral - t.lateral) < t.halfWidth + TRAPS.CAR_HALF_WIDTH;
}
