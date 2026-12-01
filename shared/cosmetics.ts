/** 車漆（Phase 5）：商店用金幣買、車庫選；比賽時全車用房主選的車漆 */
export interface Paint { id: string; color: string; dark: string; price: number }

export const PAINTS: readonly Paint[] = [
  { id: 'blue', color: '#2e6fe0', dark: '#1d4fb0', price: 0 },
  { id: 'red', color: '#d8402f', dark: '#a52a1e', price: 80 },
  { id: 'lime', color: '#7cc63a', dark: '#548f22', price: 80 },
  { id: 'cream', color: '#e9dfc4', dark: '#b9ad8e', price: 120 },
  { id: 'black', color: '#2a2c31', dark: '#17181b', price: 150 },
  { id: 'orange', color: '#f08a24', dark: '#b8611a', price: 150 },
  { id: 'pink', color: '#e86fae', dark: '#b34a85', price: 200 },
  { id: 'gold', color: '#d9b23a', dark: '#a6841f', price: 400 },
];

export const DEFAULT_PAINT = 'blue';

export function paintById(id: string | undefined): Paint {
  return PAINTS.find((p) => p.id === id) ?? PAINTS[0];
}

/** 一局拿到的金幣：每 100 m 1 枚、正式比賽獲勝 +40、每次修理 +5、每次救援 +10、抵達終點 +20 */
export function coinsForRace(r: { distance: number; reason: string; winner?: string; players: { id: number; role?: string; fixes?: number; rescues?: number }[] }, youId: number): number {
  const me = r.players.find((p) => p.id === youId);
  if (!me) return 0;
  let c = Math.floor(r.distance / 100);
  if (r.reason === 'finish') c += 20;
  const myTeam = me.role === 'impostor' ? 'impostor' : 'crew';
  // 勝利獎勵只給有內鬼的正式比賽（教學沒有對手）
  if (me.role && me.role !== 'none' && r.winner === myTeam) c += 40;
  c += (me.fixes ?? 0) * 5 + (me.rescues ?? 0) * 10;
  return c;
}
