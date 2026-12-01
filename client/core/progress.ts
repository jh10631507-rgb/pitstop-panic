/** 進度（Phase 5）：個人戰績、金幣、已購車漆、車庫選擇。存在本機 localStorage。 */
import { store } from './storage.ts';
import { PAINTS, DEFAULT_PAINT, coinsForRace, paintById } from '../../shared/cosmetics.ts';
import type { RaceResult } from '../../shared/protocol.ts';

const KEY = 'pp.progress.v1';

export interface Progress {
  coins: number;
  owned: string[];
  paint: string;
  races: number;
  finishes: number;
  crewGames: number; crewWins: number;
  impostorGames: number; impostorWins: number;
  distance: number;
  driveSec: number;
  fixes: number;
  rescues: number;
  best: number | null;
  /** 最近記錄過的局（避免重連重送結算時重複記錄） */
  seen: string[];
}

function fresh(): Progress {
  return { coins: 0, owned: [DEFAULT_PAINT], paint: DEFAULT_PAINT, races: 0, finishes: 0, crewGames: 0, crewWins: 0, impostorGames: 0, impostorWins: 0, distance: 0, driveSec: 0, fixes: 0, rescues: 0, best: null, seen: [] };
}

export function loadProgress(): Progress {
  try {
    const raw = store.local.get(KEY);
    if (raw) {
      const p = { ...fresh(), ...JSON.parse(raw) } as Progress;
      if (!Array.isArray(p.owned)) p.owned = [DEFAULT_PAINT];
      if (!p.owned.includes(DEFAULT_PAINT)) p.owned.unshift(DEFAULT_PAINT);
      if (!p.owned.includes(p.paint)) p.paint = DEFAULT_PAINT;
      if (!Array.isArray(p.seen)) p.seen = [];
      return p;
    }
  } catch { /* 壞掉就重來 */ }
  return fresh();
}

export function resetProgress(): Progress {
  const p = fresh();
  saveProgress(p);
  return p;
}

export function saveProgress(p: Progress): void {
  store.local.set(KEY, JSON.stringify(p));
}

/** 結算時記錄一局；回傳拿到的金幣 */
export function recordRace(p: Progress, r: RaceResult, youId: number, key = ''): number {
  const me = r.players.find((x) => x.id === youId);
  if (!me || r.reason === 'abandoned') return 0;
  if (key) {
    if (p.seen.includes(key)) return -1;
    p.seen.push(key);
    if (p.seen.length > 20) p.seen.shift();
  }
  p.races++;
  if (r.reason === 'finish') {
    p.finishes++;
    if (p.best === null || r.timeSec < p.best) p.best = r.timeSec;
  }
  if (me.role === 'impostor') { p.impostorGames++; if (r.winner === 'impostor') p.impostorWins++; }
  else if (me.role === 'crew') { p.crewGames++; if (r.winner === 'crew') p.crewWins++; }
  p.distance += r.distance;
  p.driveSec += me.driveSec;
  p.fixes += me.fixes ?? 0;
  p.rescues += me.rescues ?? 0;
  const c = coinsForRace(r, youId);
  p.coins += c;
  saveProgress(p);
  return c;
}

export function buyPaint(p: Progress, id: string): boolean {
  const paint = PAINTS.find((x) => x.id === id);
  if (!paint || p.owned.includes(id) || p.coins < paint.price) return false;
  p.coins -= paint.price;
  p.owned.push(id);
  saveProgress(p);
  return true;
}

export function selectPaint(p: Progress, id: string): boolean {
  if (!p.owned.includes(id)) return false;
  p.paint = id;
  saveProgress(p);
  return true;
}

export { paintById };
