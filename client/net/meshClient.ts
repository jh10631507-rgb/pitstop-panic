/**
 * 玩家端：加入別人頁面主持的房間（artifact `room` 能力，只用 presence）。
 *
 * 握手：產生握手編號 cn，presence 帶上自己的公鑰與加密封包（第一則可靠訊息是 hello，接著 join）。
 * 主機看到後建立連線，在它的 presence `ch[我的 peer]` 放回加密封包。
 * 太久沒收到新封包（主機重新整理、平台長時間斷線）就換一個握手編號重新握手，用重連憑證接回原本的位置。
 */
import type { ClientMessage, ServerMessage, Snapshot } from '../../shared/protocol.ts';
import { decodeSnapshot, makeSnapshot, BIN_SNAPSHOT, INPUT_BYTES } from '../../shared/protocol.ts';
import { PROTOCOL_VERSION } from '../../shared/config.ts';
import type { RoomApi, NamedRoom, PeersChange, Unsubscribe } from './roomApi.ts';
import { PRESENCE_LIMIT, isTerminal } from './roomApi.ts';
import { deriveChannel } from './secureChannel.ts';
import type { KeyBox, SealedChannel } from './secureChannel.ts';
import { encodeClientPacket, decodeHostPacket, utf8Len } from './wire.ts';
import type { HostPacket } from './wire.ts';
import {
  TRANSPORT_V, namedRoomFor, aadHostToClient, aadClientToHost, INPUT_WINDOW, STALE_MS, REHANDSHAKE_MS, HOST_LOST_MS,
  HOST_FIRST_SEEN_MS, randomU31, asRecord,
} from './meshCommon.ts';
import type { RoomAd } from './meshCommon.ts';

export interface TokenStore {
  get(key: string): string | null;
  set(key: string, value: string): void;
}

export interface SessionDeps {
  api: RoomApi;
  keys: KeyBox;
  ad: RoomAd;
  name: string;
  uid: string;
  tokens: TokenStore;
  log: (msg: string) => void;
}

/** host：主機離線或重新整理；unreachable：連不上；refused：被拒絕（錯誤已轉給畫面）；left：正常離開 */
export type SessionEnd = 'host' | 'unreachable' | 'refused' | 'left';

const POOL = 8;
/** 加入後多久還沒收到房間資訊就放棄 */
const JOIN_TIMEOUT_MS = 20_000;

export class RemoteSession {
  onMessage: (m: ServerMessage) => void = () => {};
  onSnapshot: (s: Snapshot, arrivalMs: number) => void = () => {};
  onEnd: (reason: SessionEnd) => void = () => {};
  rtt = 0;
  bytesIn = 0;
  /** 已經收到房間資訊（真的在房間裡了） */
  joined = false;
  readonly ad: RoomAd;
  private deps: SessionDeps;
  private named: NamedRoom | null = null;
  private unsub: Unsubscribe | null = null;
  private chan: SealedChannel | null = null;
  private myPeer = '';
  private cn = 0;
  private outbox: { seq: number; text: string; bytes: number }[] = [];
  private nextSeq = 1;
  private lastIn = 0;
  private inputs: Uint8Array[] = [];
  private nextInput = 1;
  private lastEntry = '';
  private rx: Promise<void> = Promise.resolve();
  private pool: Snapshot[] = [];
  private poolIdx = 0;
  private lastSnapTick = -1;
  private openedAt = 0;
  private hostSeenAt = 0;
  private hostGoneAt = 0;
  private goodAt = 0;
  private handshakeAt = 0;
  private everWelcomed = false;
  private firstHandshake = true;
  private timer = 0;
  private pingTimer = 0;
  private leaveTimer = 0;
  private wantFlush = false;
  private flushing = false;
  private ended = false;

  constructor(deps: SessionDeps) {
    this.deps = deps;
    this.ad = deps.ad;
    for (let i = 0; i < POOL; i++) this.pool.push(makeSnapshot());
  }

  private get tokenKey(): string {
    return `pp.tok.${this.ad.epoch}`;
  }

  get reconnecting(): boolean {
    if (this.ended || !this.joined) return false;
    return this.hostGoneAt > 0 || performance.now() - Math.max(this.goodAt, this.handshakeAt) > STALE_MS;
  }

  async open(): Promise<void> {
    this.openedAt = performance.now();
    let named: NamedRoom;
    let chan: SealedChannel | null;
    try {
      [named, chan] = await Promise.all([this.deps.api.join(namedRoomFor(this.ad.code)), deriveChannel(this.deps.keys, this.ad.pk)]);
    } catch (e) {
      this.deps.log(`join ${this.ad.code} failed: ${(e as { code?: string })?.code ?? e}`);
      this.end('unreachable');
      return;
    }
    if (this.ended) { void named.leave().catch(() => {}); return; }
    if (!chan) { void named.leave().catch(() => {}); this.end('unreachable'); return; }
    this.named = named;
    this.chan = chan;
    for (const p of named.peers()) if (p.isMe && p.sameTab) this.myPeer = p.peer;
    this.unsub = named.onPeers((c) => this.onPeers(c), (e) => {
      this.deps.log(`room ${this.ad.code}: ${e.code}`);
      if (isTerminal(e.code) || e.code === 'not_permitted' || e.code === 'upstream_error' || e.code === 'limit_reached') this.end('unreachable');
    });
    this.handshake();
    this.timer = setInterval(() => this.watchdog(), 500) as unknown as number;
    this.pingTimer = setInterval(() => {
      if (this.everWelcomed) this.queue({ t: 'ping', ct: performance.now(), rtt: Math.round(this.rtt) });
    }, 2000) as unknown as number;
  }

  // ───────────────────────────── 送出 ─────────────────────────────

  send(m: ClientMessage): void {
    if (this.ended) return;
    this.queue(m);
  }

  sendInput(d: Uint8Array): void {
    if (this.ended || d.length !== INPUT_BYTES) return;
    this.inputs.push(d.slice());
    if (this.inputs.length > INPUT_WINDOW) this.inputs.shift();
    this.nextInput++;
    this.requestFlush();
  }

  /** 主動離開：通知主機，收到 left（或逾時）就結束 */
  leave(): void {
    if (this.ended || this.leaveTimer) return;
    this.queue({ t: 'leave' });
    this.leaveTimer = setTimeout(() => {
      this.onMessage({ t: 'left', reason: 'left' });
      this.end('left');
    }, 2500) as unknown as number;
  }

  /** 安靜地結束（不通知畫面） */
  close(): void {
    this.onEnd = () => {};
    this.end('left');
  }

  private queue(m: ClientMessage): void {
    const text = JSON.stringify(m);
    this.outbox.push({ seq: this.nextSeq++, text, bytes: utf8Len(text) });
    this.requestFlush();
  }

  private handshake(): void {
    this.cn = randomU31();
    this.outbox = [];
    this.nextSeq = 1;
    this.lastIn = 0;
    this.inputs = [];
    this.nextInput = 1;
    this.lastEntry = '';
    this.handshakeAt = performance.now();
    const hello: ClientMessage = { t: 'hello', v: PROTOCOL_VERSION, name: this.deps.name, uid: this.deps.uid };
    const token = this.deps.tokens.get(this.tokenKey);
    if (token) hello.token = token;
    this.queue(hello);
    if (this.firstHandshake) this.queue({ t: 'join', code: this.ad.code });
    this.firstHandshake = false;
  }

  private requestFlush(): void {
    this.wantFlush = true;
    if (this.flushing) return;
    this.flushing = true;
    queueMicrotask(() => { void this.runFlush(); });
  }

  private async runFlush(): Promise<void> {
    try {
      while (this.wantFlush && !this.ended) {
        this.wantFlush = false;
        await this.flushOnce();
      }
    } finally {
      this.flushing = false;
    }
  }

  private async flushOnce(): Promise<void> {
    const named = this.named;
    const chan = this.chan;
    if (!named || !chan) return;
    const fixed = 200 + this.deps.keys.pub.length + this.ad.hostPeer.length;
    const maxPlain = Math.floor(((PRESENCE_LIMIT - fixed) * 3) / 4) - 28;
    let used = 20 + this.inputs.length * INPUT_BYTES;
    let count = 0;
    for (const m of this.outbox) {
      if (count >= 255) break;
      if (count > 0 && used + 2 + m.bytes > maxPlain) break;
      used += 2 + m.bytes;
      count++;
    }
    const cn = this.cn;
    const pkt = encodeClientPacket({
      ackIn: this.lastIn,
      firstSeq: this.outbox[0]?.seq ?? 0,
      msgs: this.outbox.slice(0, count).map((m) => m.text),
      firstInput: this.nextInput - this.inputs.length,
      inputs: this.inputs,
    });
    const d = await chan.seal(pkt, aadClientToHost(cn));
    if (cn !== this.cn || this.ended) return;
    const pp = { v: TRANSPORT_V, r: 'c', c: this.ad.code, h: this.ad.hostPeer, ep: this.ad.epoch, pk: this.deps.keys.pub, cn, d };
    try {
      await named.presence({ pp });
    } catch (e) {
      this.deps.log(`presence failed: ${(e as { code?: string })?.code ?? e}`);
    }
  }

  // ───────────────────────────── 接收 ─────────────────────────────

  private onPeers(c: PeersChange): void {
    if (this.ended) return;
    const now = performance.now();
    for (const p of c.peers) if (p.isMe && p.sameTab) this.myPeer = p.peer;
    const host = c.peers.find((p) => p.peer === this.ad.hostPeer);
    if (!host) {
      if (this.hostSeenAt && !this.hostGoneAt) this.hostGoneAt = now;
      return;
    }
    this.hostGoneAt = 0;
    if (!this.hostSeenAt) this.hostSeenAt = now;
    const pp = asRecord(host.presence?.pp);
    if (!pp || pp.v !== TRANSPORT_V || pp.r !== 'h' || pp.c !== this.ad.code) return;
    if (pp.ep !== this.ad.epoch) { this.end('host'); return; } // 主機頁面重新整理過：房間已經不在了
    if (pp.pk !== this.ad.pk) { this.end('unreachable'); return; }
    const ch = asRecord(pp.ch);
    const entry = ch && this.myPeer ? ch[this.myPeer] : undefined;
    if (typeof entry !== 'string' || entry === this.lastEntry) return;
    this.lastEntry = entry;
    this.bytesIn += entry.length;
    const cn = this.cn;
    const chan = this.chan!;
    this.rx = this.rx.then(async () => {
      const pt = await chan.open(entry, aadHostToClient(cn));
      if (!pt || cn !== this.cn || this.ended) return;
      const pkt = decodeHostPacket(pt);
      if (!pkt || pkt.cn !== cn) return;
      this.goodAt = performance.now();
      this.process(pkt);
    });
  }

  private process(pkt: HostPacket): void {
    while (this.outbox.length && this.outbox[0].seq <= pkt.ackIn) this.outbox.shift();
    let advanced = false;
    for (let i = 0; i < pkt.msgs.length; i++) {
      const seq = pkt.firstSeq + i;
      if (seq !== this.lastIn + 1) continue;
      this.lastIn = seq;
      advanced = true;
      this.dispatch(pkt.msgs[i]);
      if (this.ended) return;
    }
    if (pkt.snap && pkt.snap[0] === BIN_SNAPSHOT) {
      const s = this.pool[this.poolIdx];
      this.poolIdx = (this.poolIdx + 1) % POOL;
      if (decodeSnapshot(pkt.snap, s) && s.tick > this.lastSnapTick) {
        this.lastSnapTick = s.tick;
        this.onSnapshot(s, performance.now());
      }
    }
    if (advanced) this.requestFlush();
  }

  private dispatch(text: string): void {
    let m: ServerMessage;
    try { m = JSON.parse(text) as ServerMessage; } catch { return; }
    if (!m || typeof m !== 'object' || typeof (m as { t?: unknown }).t !== 'string') return;
    switch (m.t) {
      case 'welcome': {
        if (typeof m.token === 'string') this.deps.tokens.set(this.tokenKey, m.token);
        const again = this.everWelcomed;
        this.everWelcomed = true;
        // 重新握手但主機已經不認得我們：大廳階段可以重新加入
        if (again && !m.resumed && this.joined) this.queue({ t: 'join', code: this.ad.code });
        return;
      }
      case 'pong': {
        const sample = performance.now() - m.ct;
        if (sample >= 0 && sample < 60_000) this.rtt = this.rtt === 0 ? sample : this.rtt + (sample - this.rtt) * 0.3;
        return;
      }
      case 'err':
        if (!this.joined && (m.code === 'ROOM_NOT_FOUND' || m.code === 'ROOM_FULL' || m.code === 'ROOM_IN_PROGRESS' || m.code === 'VERSION')) {
          this.onMessage(m);
          this.end('refused');
          return;
        }
        break;
      case 'room':
        this.joined = true;
        break;
      case 'left':
        this.onMessage(m);
        this.end('left');
        return;
      default:
        break;
    }
    this.onMessage(m);
  }

  private watchdog(): void {
    if (this.ended) return;
    const now = performance.now();
    if (this.hostGoneAt && now - this.hostGoneAt > HOST_LOST_MS) { this.end('host'); return; }
    if (!this.hostSeenAt && now - this.openedAt > HOST_FIRST_SEEN_MS) { this.end('unreachable'); return; }
    if (!this.joined && now - this.openedAt > JOIN_TIMEOUT_MS) { this.end('unreachable'); return; }
    if (this.hostSeenAt && !this.hostGoneAt && now - Math.max(this.goodAt, this.handshakeAt) > REHANDSHAKE_MS) {
      this.deps.log(`room ${this.ad.code}: no packets, re-handshaking`);
      this.handshake();
    }
  }

  private end(reason: SessionEnd): void {
    if (this.ended) return;
    this.ended = true;
    clearInterval(this.timer);
    clearInterval(this.pingTimer);
    clearTimeout(this.leaveTimer);
    this.unsub?.();
    this.unsub = null;
    const named = this.named;
    this.named = null;
    if (named) void named.leave().catch(() => {});
    this.onEnd(reason);
  }
}
