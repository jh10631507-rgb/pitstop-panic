/**
 * WebSocket 連線：hello/重連憑證、JSON 與二進位分流、延遲量測、斷線自動重連（60 秒內）。
 */
import type { ClientMessage, ServerMessage, Snapshot } from '../../shared/protocol.ts';
import { decodeSnapshot, makeSnapshot, BIN_SNAPSHOT } from '../../shared/protocol.ts';
import { NET, PROTOCOL_VERSION } from '../../shared/config.ts';
import { store } from '../core/storage.ts';
import type { ConnStatus, MultiplayerState, NetLike } from './types.ts';

export type { ConnStatus };

const POOL_SIZE = 48;

export class Connection implements NetLike {
  status: ConnStatus = 'idle';
  rtt = 0;
  token: string;
  readonly multiplayer: MultiplayerState = 'server';
  onMessage: (m: ServerMessage) => void = () => {};
  onSnapshot: (s: Snapshot, arrivalMs: number) => void = () => {};
  onStatus: (s: ConnStatus) => void = () => {};
  onMultiplayer: (s: MultiplayerState) => void = () => {};
  /** 統計：每秒下行位元組 */
  bytesIn = 0;
  bytesInRate = 0;
  private ws: WebSocket | null = null;
  private url: string;
  private name = '';
  private uid = '';
  private pingTimer = 0;
  private reconnectTimer = 0;
  private reconnectStarted = 0;
  private wantOpen = false;
  private pool: Snapshot[] = [];
  private poolIdx = 0;
  private bytesWindowStart = performance.now();
  private queue: ClientMessage[] = [];
  private welcomed = false;

  constructor(url?: string) {
    const loc = window.location;
    this.url = url ?? `${loc.protocol === 'https:' ? 'wss' : 'ws'}://${loc.host}/ws`;
    this.token = store.session.get('pp.token') ?? '';
    for (let i = 0; i < POOL_SIZE; i++) this.pool.push(makeSnapshot());
  }

  connect(name: string, uid: string): void {
    this.name = name;
    this.uid = uid;
    this.wantOpen = true;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    this.open();
  }

  private setStatus(s: ConnStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.onStatus(s);
  }

  private open(): void {
    this.setStatus(this.reconnectStarted ? 'reconnecting' : 'connecting');
    this.welcomed = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      const hello: ClientMessage = { t: 'hello', v: PROTOCOL_VERSION, name: this.name, uid: this.uid };
      if (this.token) hello.token = this.token;
      ws.send(JSON.stringify(hello));
    };
    ws.onmessage = (ev: MessageEvent) => {
      const now = performance.now();
      if (typeof ev.data === 'string') {
        this.bytesIn += ev.data.length;
        let m: ServerMessage;
        try { m = JSON.parse(ev.data) as ServerMessage; } catch { return; }
        if (m.t === 'welcome') {
          this.token = m.token;
          store.session.set('pp.token', m.token);
          this.welcomed = true;
          this.reconnectStarted = 0;
          this.setStatus('open');
          this.startPing();
          const q = this.queue;
          this.queue = [];
          for (const qm of q) this.send(qm);
        } else if (m.t === 'pong') {
          const sample = now - m.ct;
          this.rtt = this.rtt === 0 ? sample : this.rtt + (sample - this.rtt) * 0.3;
        }
        this.onMessage(m);
      } else {
        const buf = new Uint8Array(ev.data as ArrayBuffer);
        this.bytesIn += buf.byteLength;
        if (buf[0] === BIN_SNAPSHOT) {
          const s = this.pool[this.poolIdx];
          this.poolIdx = (this.poolIdx + 1) % POOL_SIZE;
          if (decodeSnapshot(buf, s)) this.onSnapshot(s, now);
        }
      }
      if (now - this.bytesWindowStart >= 1000) {
        this.bytesInRate = (this.bytesIn * 1000) / (now - this.bytesWindowStart);
        this.bytesIn = 0;
        this.bytesWindowStart = now;
      }
    };
    ws.onclose = (ev: CloseEvent) => {
      this.stopPing();
      if (this.ws === ws) this.ws = null;
      if (ev.code === 4000) { this.setStatus('closed'); return; } // 被同一身分的新連線取代
      if (this.wantOpen) this.scheduleReconnect();
      else this.setStatus('closed');
    };
    ws.onerror = () => { /* onclose 會接著觸發 */ };
  }

  private scheduleReconnect(): void {
    if (!this.reconnectStarted) this.reconnectStarted = performance.now();
    const elapsed = performance.now() - this.reconnectStarted;
    if (elapsed > NET.RECONNECT_GRACE_SEC * 1000) {
      this.setStatus('closed');
      this.wantOpen = false;
      return;
    }
    this.setStatus('reconnecting');
    const delay = Math.min(4000, 500 * Math.pow(1.6, Math.floor(elapsed / 1500)));
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = window.setTimeout(() => this.open(), delay);
  }

  private startPing(): void {
    this.stopPing();
    const ping = () => this.send({ t: 'ping', ct: performance.now(), rtt: Math.round(this.rtt) });
    ping();
    this.pingTimer = window.setInterval(ping, NET.PING_INTERVAL_MS);
  }

  private stopPing(): void {
    clearInterval(this.pingTimer);
    this.pingTimer = 0;
  }

  get isOpen(): boolean {
    return !!this.ws && this.ws.readyState === WebSocket.OPEN && this.welcomed;
  }

  send(m: ClientMessage): void {
    if (this.isOpen) this.ws!.send(JSON.stringify(m));
    else if (m.t !== 'ping') this.queue.push(m);
  }

  sendBinary(data: Uint8Array<ArrayBuffer>): void {
    if (this.isOpen && this.ws!.bufferedAmount < 16 * 1024) this.ws!.send(data);
  }

  pump(_now: number): void { /* 伺服器在遠端，不需要推進 */ }

  hostsRoom(_code: string): boolean {
    return false;
  }

  /** 主動離開：不再重連，清除憑證 */
  forget(): void {
    this.token = '';
    store.session.remove('pp.token');
  }

  close(): void {
    this.wantOpen = false;
    clearTimeout(this.reconnectTimer);
    this.stopPing();
    this.ws?.close();
    this.ws = null;
    this.setStatus('closed');
  }
}
