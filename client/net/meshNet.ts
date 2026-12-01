/**
 * artifact 版的「伺服器連線」：頁內主機（HostEngine）＋本機迴路（LocalSession）。
 * 多人連線（room 能力的 presence 傳輸）在 meshRemote.ts，透過 attachRemote 接上；沒有接上時只能玩教學。
 */
import type { ClientMessage, ServerMessage, Snapshot } from '../../shared/protocol.ts';
import type { ConnStatus, MultiplayerState, NetLike } from './types.ts';
import { HostEngine } from './hostEngine.ts';
import { LocalSession } from './localSession.ts';

/** 遠端（多人）部分的介面：meshRemote.ts 實作 */
export interface RemotePart {
  readonly multiplayer: MultiplayerState;
  onMultiplayer: (s: MultiplayerState) => void;
  /** 處理一則訊息；回傳 true 表示已接手（加入別人的房間、快速加入、遠端房間內的指令） */
  handle(m: ClientMessage): boolean;
  /** 遠端房間中時接手輸入 */
  sendBinary(d: Uint8Array): boolean;
  readonly active: boolean;
  readonly rtt: number;
  readonly bytesIn: number;
  readonly reconnecting: boolean;
  afterTick(now: number): void;
  setIdentity(name: string, uid: string): void;
  dispose(): void;
}

export interface MeshNetOptions {
  dev: boolean;
  log?: (msg: string) => void;
}

export class MeshNet implements NetLike {
  status: ConnStatus = 'idle';
  bytesInRate = 0;
  onMessage: (m: ServerMessage) => void = () => {};
  onSnapshot: (s: Snapshot, arrivalMs: number) => void = () => {};
  onStatus: (s: ConnStatus) => void = () => {};
  onMultiplayer: (s: MultiplayerState) => void = () => {};
  readonly host: HostEngine;
  readonly local: LocalSession;
  private remote: RemotePart | null = null;
  private name = '';
  private uid = '';
  private bytesWindow = 0;
  private bytesAt = 0;

  constructor(opts: MeshNetOptions) {
    this.host = new HostEngine({ dev: opts.dev, log: opts.log, isCodeTaken: (c) => this.remoteCodeTaken(c) });
    this.host.afterTick = () => this.remote?.afterTick(performance.now());
    this.local = new LocalSession(this.host.lobby);
    this.local.onMessage = (m) => {
      if (this.remote?.active) return; // 正在別人的房間裡：本機大廳的訊息不轉給畫面
      this.deliver(m);
    };
    this.local.onSnapshot = (s, at) => {
      if (!this.remote?.active) this.onSnapshot(s, at);
    };
    this.host.start();
  }

  remoteCodeTaken: (code: string) => boolean = () => false;

  attachRemote(r: RemotePart): void {
    this.remote = r;
    r.setIdentity(this.name, this.uid);
    r.onMultiplayer = (s) => this.onMultiplayer(s);
    this.onMultiplayer(r.multiplayer);
  }

  get multiplayer(): MultiplayerState {
    return this.remote ? this.remote.multiplayer : 'off';
  }

  get rtt(): number {
    return this.remote?.active ? this.remote.rtt : 0;
  }

  /** 遠端部分轉來的訊息也走這裡 */
  deliver(m: ServerMessage): void {
    if (m.t === 'welcome') this.setStatus('open');
    this.onMessage(m);
  }

  private setStatus(s: ConnStatus): void {
    if (this.status === s) return;
    this.status = s;
    this.onStatus(s);
  }

  connect(name: string, uid: string): void {
    this.name = name;
    this.uid = uid;
    this.remote?.setIdentity(name, uid);
    this.setStatus('connecting');
    this.local.connect(name, uid);
  }

  send(m: ClientMessage): void {
    if (m.t === 'hello' || m.t === 'ping') return;
    if (m.t === 'name') {
      this.name = m.name;
      this.remote?.setIdentity(m.name, this.uid);
      this.local.send(m);
      this.remote?.handle(m);
      return;
    }
    if (this.remote?.handle(m)) return;
    if (m.t === 'join' || m.t === 'quick') {
      // 沒有多人連線：只有本頁面主持的房間能加入
      if (m.t === 'join' && this.host.lobby.rooms.has(m.code)) { this.local.send(m); return; }
      this.deliver({ t: 'err', code: 'OFFLINE' });
      return;
    }
    this.local.send(m);
  }

  sendBinary(d: Uint8Array<ArrayBuffer>): void {
    if (this.remote?.sendBinary(d)) return;
    this.local.sendBinary(d);
  }

  pump(now: number): void {
    this.host.pump(now);
    if (this.remote) {
      const st = this.remote.reconnecting ? 'reconnecting' : this.status === 'reconnecting' ? 'open' : this.status;
      if (st !== this.status && this.status !== 'idle' && this.status !== 'connecting') this.setStatus(st);
    }
    if (now - this.bytesAt >= 1000) {
      const total = this.remote?.bytesIn ?? 0;
      this.bytesInRate = this.bytesAt ? ((total - this.bytesWindow) * 1000) / (now - this.bytesAt) : 0;
      this.bytesWindow = total;
      this.bytesAt = now;
    }
  }

  hostsRoom(code: string): boolean {
    const r = this.host.lobby.rooms.get(code);
    return !!r && !r.tutorial;
  }

  forget(): void { /* 頁內主機的 session 隨頁面消失 */ }

  close(): void {
    this.host.stop();
    this.remote?.dispose();
  }
}
