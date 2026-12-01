/**
 * 頁內主機：把伺服器的 Lobby/Room（純 TypeScript、不依賴 Node）放進瀏覽器，以 30 Hz 推進。
 * artifact 版沒有可連的 Node 伺服器，建立房間的玩家頁面就是這一局的權威伺服器（D-028）。
 *
 * 推進方式：setTimeout 自我校正迴圈 + 每個渲染幀補跑到期的 tick（計時器被瀏覽器延後時不會掉 tick）。
 * 落後超過 250 ms（分頁被切到背景）就直接跳過，不補跑，讓模擬變慢而不是突然快轉。
 */
import { Lobby } from '../../server/lobby.ts';
import type { LobbyOptions } from '../../server/lobby.ts';
import { NET } from '../../shared/config.ts';

const TICK_MS = 1000 / NET.SIM_HZ;

function randomU32(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0];
}

function randomToken(): string {
  const a = new Uint8Array(18);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface HostEngineOptions {
  dev: boolean;
  log?: (msg: string) => void;
  isCodeTaken?: (code: string) => boolean;
}

export class HostEngine {
  readonly lobby: Lobby;
  /** 每個 tick 之後呼叫（傳輸層在這裡送出快照） */
  afterTick: () => void = () => {};
  ticks = 0;
  resyncs = 0;
  maxTickMs = 0;
  private nextAt = 0;
  private timer = 0;
  private running = false;

  constructor(opts: HostEngineOptions) {
    const lobbyOpts: LobbyOptions = {
      dev: opts.dev,
      now: () => Date.now(),
      randomInt: (max) => randomU32() % max,
      randomToken,
      randomSeed: randomU32,
      log: opts.log ?? (() => {}),
      isCodeTaken: opts.isCodeTaken,
    };
    this.lobby = new Lobby(lobbyOpts);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.nextAt = performance.now() + TICK_MS;
    this.loop();
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
  }

  private loop = (): void => {
    if (!this.running) return;
    this.pump(performance.now());
    const wait = Math.max(1, Math.min(TICK_MS, this.nextAt - performance.now()));
    this.timer = setTimeout(this.loop, wait) as unknown as number;
  };

  /** 跑完所有到期的 tick */
  pump(now: number): void {
    if (!this.running) return;
    if (now - this.nextAt > 250) {
      // 分頁在背景或長時間卡住：不補跑
      this.nextAt = now;
      this.resyncs++;
    }
    let n = 0;
    while (now >= this.nextAt && n < 8) {
      const t0 = performance.now();
      this.lobby.tick();
      this.ticks++;
      this.afterTick();
      const dt = performance.now() - t0;
      if (dt > this.maxTickMs) this.maxTickMs = dt;
      this.nextAt += TICK_MS;
      n++;
    }
  }
}
