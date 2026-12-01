/**
 * 無頭測試客戶端（只存在於測試程式，正式遊戲流程不會使用）：用 Node 內建 WebSocket 連到真的伺服器。
 */
import type { ServerMessage, ClientMessage, Snapshot, InputFrame } from '../../shared/protocol.ts';
import { decodeSnapshot, makeSnapshot, encodeInput, makeInputFrame } from '../../shared/protocol.ts';
import { PROTOCOL_VERSION } from '../../shared/config.ts';

export class WsTestClient {
  ws: WebSocket;
  msgs: ServerMessage[] = [];
  snaps: Snapshot[] = [];
  closedCode = -1;
  token = '';
  youId = 0;
  seq = 0;
  name: string;
  private waiters: (() => void)[] = [];

  constructor(url: string, name: string) {
    this.name = name;
    this.ws = new WebSocket(url);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data === 'string') {
        const m = JSON.parse(ev.data) as ServerMessage;
        this.msgs.push(m);
        if (m.t === 'welcome') this.token = m.token;
        if (m.t === 'room') this.youId = m.youId;
      } else {
        const s = makeSnapshot();
        if (decodeSnapshot(new Uint8Array(ev.data as ArrayBuffer), s)) this.snaps.push(s);
      }
      const w = this.waiters;
      this.waiters = [];
      for (const fn of w) fn();
    };
    this.ws.onclose = (ev: CloseEvent) => {
      this.closedCode = ev.code;
      const w = this.waiters;
      this.waiters = [];
      for (const fn of w) fn();
    };
  }

  opened(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return Promise.resolve();
    return new Promise((res, rej) => {
      this.ws.addEventListener('open', () => res(), { once: true });
      this.ws.addEventListener('error', () => rej(new Error('ws error')), { once: true });
    });
  }

  send(m: ClientMessage): void {
    this.ws.send(JSON.stringify(m));
  }

  async hello(token?: string): Promise<void> {
    await this.opened();
    this.send({ t: 'hello', v: PROTOCOL_VERSION, name: this.name, uid: 'test-' + this.name, token });
    await this.waitFor((c) => c.msgs.some((m) => m.t === 'welcome'));
  }

  input(partial: Partial<InputFrame> = {}): void {
    this.seq++;
    const buf = new Uint8Array(15);
    encodeInput({ ...makeInputFrame(), ...partial, seq: this.seq }, buf);
    this.ws.send(buf);
  }

  last<T extends ServerMessage['t']>(t: T): Extract<ServerMessage, { t: T }> | undefined {
    for (let i = this.msgs.length - 1; i >= 0; i--) if (this.msgs[i].t === t) return this.msgs[i] as Extract<ServerMessage, { t: T }>;
    return undefined;
  }

  lastSnap(): Snapshot | undefined {
    return this.snaps[this.snaps.length - 1];
  }

  playerIn(s: Snapshot | undefined, id: number) {
    if (!s) return undefined;
    for (let i = 0; i < s.playerCount; i++) if (s.players[i].id === id) return s.players[i];
    return undefined;
  }

  waitFor(pred: (c: WsTestClient) => boolean, timeoutMs = 8000): Promise<void> {
    return new Promise((resolve, reject) => {
      const deadline = Date.now() + timeoutMs;
      const check = () => {
        if (pred(this)) { resolve(); return; }
        if (Date.now() > deadline) { reject(new Error(`${this.name}: waitFor timeout`)); return; }
        this.waiters.push(check);
        setTimeout(() => { const i = this.waiters.indexOf(check); if (i >= 0) { this.waiters.splice(i, 1); check(); } }, 100);
      };
      check();
    });
  }

  close(): void {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
