/** 建立可控時間的 Lobby，與三人進房到開賽的捷徑 */
import { Lobby } from '../../server/lobby.ts';
import type { MatchRecord } from '../../server/room.ts';
import { FakeClient } from './fakeClient.ts';
import { NET, RACE } from '../../shared/config.ts';

export interface Harness {
  lobby: Lobby;
  clock: { t: number };
  logs: string[];
  matches: MatchRecord[];
  tick(n?: number): void;
  client(name: string): FakeClient;
}

export function makeHarness(dev = true): Harness {
  const clock = { t: 1_000_000 };
  const logs: string[] = [];
  const matches: MatchRecord[] = [];
  let tokenN = 0;
  let rnd = 12345;
  const lobby = new Lobby({
    dev,
    now: () => clock.t,
    randomInt: (n) => { rnd = (rnd * 1103515245 + 12345) >>> 0; return rnd % n; },
    randomToken: () => `tok${++tokenN}`,
    randomSeed: () => 4242,
    log: (m) => logs.push(m),
    onMatchEnd: (r) => matches.push(r),
  });
  return {
    lobby, clock, logs, matches,
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        clock.t += 1000 / NET.SIM_HZ;
        lobby.tick();
      }
    },
    client(name: string) {
      return new FakeClient(lobby, name).hello();
    },
  };
}

/** 三人進房、準備、開始，並跑完倒數 */
export function startRace(h: Harness, opts: { straight?: boolean; skipCountdown?: boolean } = {}): FakeClient[] {
  const a = h.client('阿甲');
  a.send({ t: 'create', dev: { straightRoad: opts.straight ?? true } });
  const code = a.room!.code;
  const b = h.client('阿乙');
  b.send({ t: 'join', code });
  const c = h.client('阿丙');
  c.send({ t: 'join', code });
  for (const x of [a, b, c]) x.send({ t: 'ready', ready: true });
  a.send({ t: 'start' });
  if (opts.skipCountdown !== false) h.tick(Math.round(RACE.COUNTDOWN_SEC * NET.SIM_HZ) + 1);
  return [a, b, c];
}
