/**
 * artifact 版多人連線：主持（HostBridge）＋加入別人的房間（RemoteSession）＋大廳房間公告。
 * 接在 MeshNet 上（MeshNet.attachRemote）。只用 room 能力的 presence：任何檢視者都能設定自己的 presence，
 * 事件 topic 則只有編輯者能送，所以不用它。
 */
import type { ClientMessage } from '../../shared/protocol.ts';
import { PROTOCOL_VERSION } from '../../shared/config.ts';
import { normalizeRoomCode } from '../../shared/roomCode.ts';
import type { MultiplayerState } from './types.ts';
import type { MeshNet, RemotePart } from './meshNet.ts';
import type { RoomApi, RoomError } from './roomApi.ts';
import { loadRoomApi, isTerminal } from './roomApi.ts';
import { makeKeyBox } from './secureChannel.ts';
import type { KeyBox } from './secureChannel.ts';
import { HostBridge } from './meshHost.ts';
import { RemoteSession } from './meshClient.ts';
import type { TokenStore } from './meshClient.ts';
import { TRANSPORT_V, randomU31, sleep, asRecord } from './meshCommon.ts';
import type { RoomAd } from './meshCommon.ts';

export interface MultiplayerOptions {
  log?: (msg: string) => void;
  /** 測試用：直接給 room API（預設讀 window.claude） */
  api?: Promise<RoomApi | null>;
  tokens?: TokenStore;
  /** 多久連不上多人大廳就顯示「無法多人連線」 */
  offAfterMs?: number;
}

/** 剛連上大廳時，其他人的 presence 會在一兩秒內陸續到達 */
const SETTLE_MS = 1800;

export function attachMultiplayer(net: MeshNet, opts: MultiplayerOptions = {}): MeshRemote {
  const r = new MeshRemote(net, opts);
  net.attachRemote(r);
  return r;
}

function memoryTokens(): TokenStore {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => { m.set(k, v); } };
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

export class MeshRemote implements RemotePart {
  multiplayer: MultiplayerState = 'pending';
  onMultiplayer: (s: MultiplayerState) => void = () => {};
  readonly epoch = randomU31();
  bridge: HostBridge | null = null;
  private net: MeshNet;
  private log: (msg: string) => void;
  private tokens: TokenStore;
  private api: RoomApi | null = null;
  private keys: KeyBox | null = null;
  private session: RemoteSession | null = null;
  private connectedAt = 0;
  private terminal = false;
  private busy = false;
  private name = '';
  private uid = '';
  private bytesBase = 0;

  constructor(net: MeshNet, opts: MultiplayerOptions) {
    this.net = net;
    this.log = opts.log ?? (() => {});
    this.tokens = opts.tokens ?? memoryTokens();
    net.remoteCodeTaken = (code) => this.ads().some((a) => a.code === code);
    void this.init(opts.api ?? loadRoomApi(), opts.offAfterMs ?? 15_000);
  }

  private setMp(s: MultiplayerState): void {
    if (this.multiplayer === s) return;
    this.multiplayer = s;
    this.onMultiplayer(s);
  }

  private async init(apiP: Promise<RoomApi | null>, offAfterMs: number): Promise<void> {
    const offTimer = setTimeout(() => { if (this.multiplayer === 'pending') this.setMp('off'); }, offAfterMs);
    const [api, keys] = await Promise.all([apiP.catch(() => null), makeKeyBox()]);
    this.keys = keys;
    if (!api) { clearTimeout(offTimer); this.setMp('off'); return; }
    this.api = api;
    this.bridge = new HostBridge({ lobby: this.net.host.lobby, api, keys, epoch: this.epoch, log: this.log });
    const onErr = (e: RoomError) => {
      this.log(`room capability: ${e.code}`);
      if (isTerminal(e.code)) {
        this.terminal = true;
        clearTimeout(offTimer);
        this.setMp('off');
        this.bridge?.disable();
      }
    };
    try {
      api.onConnection((c) => {
        if (!c || this.terminal) return;
        if (!this.connectedAt) this.connectedAt = performance.now();
        clearTimeout(offTimer);
        this.setMp('ready');
      }, onErr);
      api.onPeers(() => {}, onErr);
    } catch (e) {
      this.log(`room capability failed: ${e}`);
      clearTimeout(offTimer);
      this.setMp('off');
    }
  }

  // ───────────────────────────── RemotePart ─────────────────────────────

  get active(): boolean {
    return !!this.session;
  }

  get rtt(): number {
    return this.session?.rtt ?? 0;
  }

  get bytesIn(): number {
    return this.bytesBase + (this.session?.bytesIn ?? 0);
  }

  get reconnecting(): boolean {
    return this.session?.reconnecting ?? false;
  }

  setIdentity(name: string, uid: string): void {
    this.name = name;
    this.uid = uid;
  }

  afterTick(now: number): void {
    this.bridge?.afterTick(now);
  }

  handle(m: ClientMessage): boolean {
    switch (m.t) {
      case 'join': {
        if (this.net.host.lobby.rooms.has(m.code) || this.multiplayer === 'off') return false;
        void this.joinCode(m.code);
        return true;
      }
      case 'quick':
        if (this.multiplayer === 'off') return false;
        void this.quick();
        return true;
      case 'create':
        if (this.session) this.detachSession(true);
        return false;
      case 'name':
        this.session?.send(m);
        return false;
      case 'leave':
        if (!this.session) return false;
        this.session.leave();
        return true;
      default:
        if (!this.session) return false;
        this.session.send(m);
        return true;
    }
  }

  sendBinary(d: Uint8Array): boolean {
    if (!this.session) return false;
    this.session.sendInput(d);
    return true;
  }

  // ───────────────────────────── 大廳公告 ─────────────────────────────

  /** 其他頁面公告的房間（本分頁自己的不算） */
  ads(): RoomAd[] {
    if (!this.api) return [];
    const out: RoomAd[] = [];
    let peers;
    try { peers = this.api.peers(); } catch { return out; }
    for (const p of peers) {
      if (p.isMe && p.sameTab) continue;
      const pp = asRecord(p.presence?.pp);
      if (!pp || pp.v !== TRANSPORT_V || typeof pp.ep !== 'number' || typeof pp.pk !== 'string' || !Array.isArray(pp.ads)) continue;
      for (const raw of pp.ads.slice(0, 8)) {
        const a = asRecord(raw);
        const code = a && typeof a.c === 'string' ? normalizeRoomCode(a.c) : null;
        if (!a || !code) continue;
        out.push({
          code, players: num(a.n), max: num(a.m), phase: String(a.p), dev: a.x === 1,
          hostPeer: p.peer, epoch: pp.ep, pk: pp.pk, protocol: num(pp.pv),
        });
      }
    }
    return out;
  }

  private async waitReady(ms: number): Promise<boolean> {
    const end = performance.now() + ms;
    while (this.multiplayer !== 'ready' && !this.terminal && performance.now() < end) await sleep(100);
    if (this.multiplayer !== 'ready') return false;
    const settleUntil = this.connectedAt + SETTLE_MS;
    while (performance.now() < settleUntil) await sleep(100);
    return true;
  }

  private async joinCode(raw: string): Promise<void> {
    const code = normalizeRoomCode(raw);
    if (!code) { this.net.deliver({ t: 'err', code: 'ROOM_NOT_FOUND' }); return; }
    if (this.busy) return;
    this.busy = true;
    try {
      if (!(await this.waitReady(12_000))) { this.net.deliver({ t: 'err', code: 'OFFLINE' }); return; }
      let ad: RoomAd | undefined;
      const end = performance.now() + 2500;
      for (;;) {
        ad = this.ads().find((a) => a.code === code);
        if (ad || performance.now() > end) break;
        await sleep(150);
      }
      if (!ad) { this.net.deliver({ t: 'err', code: 'ROOM_NOT_FOUND' }); return; }
      if (ad.protocol !== PROTOCOL_VERSION) { this.net.deliver({ t: 'err', code: 'VERSION' }); return; }
      this.openSession(ad);
    } finally {
      this.busy = false;
    }
  }

  private async quick(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      if (!(await this.waitReady(12_000))) { this.net.deliver({ t: 'err', code: 'OFFLINE' }); return; }
      const open = this.ads().filter((a) => a.phase === 'lobby' && a.players > 0 && a.players < a.max && !a.dev && a.protocol === PROTOCOL_VERSION);
      if (open.length) {
        const most = Math.max(...open.map((a) => a.players));
        const best = open.filter((a) => a.players === most);
        this.openSession(best[Math.floor(Math.random() * best.length)]);
        return;
      }
      // 沒有等人的房間：自己開一間（頁內 Lobby 的快速加入會建立新房間）
      this.net.local.send({ t: 'quick' });
    } finally {
      this.busy = false;
    }
  }

  private openSession(ad: RoomAd): void {
    if (!this.api || !this.keys) { this.net.deliver({ t: 'err', code: 'OFFLINE' }); return; }
    this.detachSession(false);
    const s = new RemoteSession({ api: this.api, keys: this.keys, ad, name: this.name, uid: this.uid, tokens: this.tokens, log: this.log });
    this.session = s;
    s.onMessage = (m) => { if (this.session === s) this.net.deliver(m); };
    s.onSnapshot = (snap, at) => { if (this.session === s) this.net.onSnapshot(snap, at); };
    s.onEnd = (reason) => {
      if (this.session !== s) return;
      this.bytesBase += s.bytesIn;
      this.session = null;
      if (reason === 'host' || reason === 'unreachable') {
        this.net.deliver(s.joined ? { t: 'left', reason: 'host' } : { t: 'err', code: 'ROOM_NOT_FOUND' });
      }
    };
    void s.open();
  }

  dispose(): void {
    this.detachSession(false);
    this.bridge?.disable();
  }

  /** 換房或建立新房間：舊連線（如果還在房間裡）先告知主機再離開 */
  private detachSession(notify: boolean): void {
    const s = this.session;
    if (!s) return;
    this.bytesBase += s.bytesIn;
    this.session = null;
    if (notify && s.joined) { s.onEnd = () => {}; s.onMessage = () => {}; s.leave(); }
    else s.close();
  }
}
