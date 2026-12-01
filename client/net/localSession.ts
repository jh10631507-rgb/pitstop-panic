/**
 * 本機玩家 ↔ 頁內 Lobby 的迴路連線。訊息照樣經過 JSON 序列化（避免共用物件），
 * 並以 microtask 非同步遞送，行為與真的網路一致（不會在伺服器處理訊息的途中重入）。
 */
import type { Lobby, ConnectionHandlers } from '../../server/lobby.ts';
import type { ClientLink } from '../../server/room.ts';
import type { ClientMessage, ServerMessage, Snapshot } from '../../shared/protocol.ts';
import { decodeSnapshot, makeSnapshot, BIN_SNAPSHOT } from '../../shared/protocol.ts';
import { PROTOCOL_VERSION } from '../../shared/config.ts';

const POOL = 8;

export class LocalSession {
  onMessage: (m: ServerMessage) => void = () => {};
  onSnapshot: (s: Snapshot, arrivalMs: number) => void = () => {};
  private lobby: Lobby;
  private handlers: ConnectionHandlers | null = null;
  private pool: Snapshot[] = [];
  private poolIdx = 0;
  private queue: (() => void)[] = [];
  private scheduled = false;

  constructor(lobby: Lobby) {
    this.lobby = lobby;
    for (let i = 0; i < POOL; i++) this.pool.push(makeSnapshot());
  }

  connect(name: string, uid: string): void {
    if (this.handlers) return;
    const link: ClientLink = {
      sendJson: (m) => {
        const copy = JSON.parse(JSON.stringify(m)) as ServerMessage;
        this.post(() => this.onMessage(copy));
      },
      sendBinary: (d) => {
        if (d[0] !== BIN_SNAPSHOT) return;
        const s = this.pool[this.poolIdx];
        this.poolIdx = (this.poolIdx + 1) % POOL;
        // 伺服器會重用送出緩衝區：當下就解碼
        if (decodeSnapshot(d, s)) this.post(() => this.onSnapshot(s, performance.now()));
      },
      bufferedAmount: () => 0,
      close: () => { this.handlers = null; },
    };
    this.handlers = this.lobby.connect(link);
    this.handlers.onText(JSON.stringify({ t: 'hello', v: PROTOCOL_VERSION, name, uid } satisfies ClientMessage));
  }

  send(m: ClientMessage): void {
    this.handlers?.onText(JSON.stringify(m));
  }

  sendBinary(d: Uint8Array): void {
    this.handlers?.onBinary(d);
  }

  private post(fn: () => void): void {
    this.queue.push(fn);
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      const q = this.queue;
      this.queue = [];
      for (const f of q) f();
    });
  }
}
