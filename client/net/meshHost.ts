/**
 * 主機端：把頁內 Lobby 的房間開放給其他頁面（artifact `room` 能力，只用 presence）。
 *
 * - 大廳（lobby）presence 公告本頁主持的房間：房號、人數、階段、主機公鑰。
 * - 每個房間加入自己的 named room `pp-<房號>`。主機的 presence 帶 `ch`：每位遠端玩家一份加密封包
 *   （可靠訊息佇列 + 最新快照 + 已收序號）。遠端玩家的 presence 帶 `d`：加密的輸入視窗與可靠訊息。
 * - 每位遠端玩家在 Lobby 眼中就是一條普通連線（ClientLink），房間邏輯完全沿用伺服器程式碼。
 */
import type { Lobby, ConnectionHandlers } from '../../server/lobby.ts';
import type { ClientLink } from '../../server/room.ts';
import type { ServerMessage } from '../../shared/protocol.ts';
import { PROTOCOL_VERSION } from '../../shared/config.ts';
import type { RoomApi, NamedRoom, PeersChange, RoomPeer, Unsubscribe } from './roomApi.ts';
import { PRESENCE_LIMIT, jsonBytes } from './roomApi.ts';
import { deriveChannel } from './secureChannel.ts';
import type { KeyBox, SealedChannel } from './secureChannel.ts';
import { encodeHostPacket, decodeClientPacket, utf8Len } from './wire.ts';
import type { ClientPacket } from './wire.ts';
import {
  TRANSPORT_V, namedRoomFor, aadHostToClient, aadClientToHost, LINK_GRACE_MS, MAX_LINKS, MAX_OUTBOX_BYTES, asRecord,
} from './meshCommon.ts';

export interface BridgeDeps {
  lobby: Lobby;
  api: RoomApi;
  keys: KeyBox;
  epoch: number;
  log: (msg: string) => void;
}

/** 只有確認（ack）要回送時，最快多久送一次 presence */
const ACK_ONLY_MIN_MS = 90;
/** 快照多久之後就不再附上（回到大廳時不必一直送舊快照） */
const SNAP_FRESH_MS = 1500;

export class HostBridge {
  private deps: BridgeDeps;
  private served = new Map<string, ServedRoom>();
  private adsJson = '';
  private adsAt = 0;
  private disabled = false;

  constructor(deps: BridgeDeps) {
    this.deps = deps;
  }

  /** 每個模擬 tick 之後呼叫 */
  afterTick(now: number): void {
    if (this.disabled) return;
    const { lobby } = this.deps;
    for (const [code, room] of lobby.rooms) {
      if (room.tutorial || room.closed || this.served.has(code)) continue;
      this.served.set(code, new ServedRoom(this.deps, code));
    }
    for (const [code, sr] of this.served) {
      const room = lobby.rooms.get(code);
      if (!room || room.closed) {
        sr.dispose();
        this.served.delete(code);
        continue;
      }
      sr.afterTick(now);
    }
    if (now - this.adsAt >= 500) {
      this.adsAt = now;
      this.publishAds();
    }
  }

  get servedCount(): number {
    return this.served.size;
  }

  /** 測試與除錯用 */
  stats(): { code: string; links: number; joined: boolean }[] {
    return [...this.served.values()].map((s) => ({ code: s.code, links: s.linkCount, joined: s.joined }));
  }

  private publishAds(): void {
    const ads: Record<string, unknown>[] = [];
    for (const [code, room] of this.deps.lobby.rooms) {
      if (room.tutorial || room.closed) continue;
      ads.push({ c: code, n: room.players.length, m: room.capacity, p: room.phase, x: room.dev ? 1 : 0 });
    }
    const pp = ads.length
      ? { v: TRANSPORT_V, ep: this.deps.epoch, pv: PROTOCOL_VERSION, pk: this.deps.keys.pub, ads: ads.slice(0, 8) }
      : null;
    const json = JSON.stringify(pp);
    if (json === this.adsJson) return;
    this.adsJson = json;
    this.deps.api.presence({ pp }).catch((e: { code?: string }) => {
      this.adsJson = '';
      this.deps.log(`ads presence failed: ${e?.code ?? e}`);
    });
  }

  disable(): void {
    this.disabled = true;
    for (const sr of this.served.values()) sr.dispose();
    this.served.clear();
  }
}

class ServedRoom {
  readonly code: string;
  private deps: BridgeDeps;
  private named: NamedRoom | null = null;
  private unsub: Unsubscribe | null = null;
  private links = new Map<string, PeerLink>();
  /** 已結束的握手（同一個 peer 用同一個握手編號回來時不再接受，逼它重新握手） */
  private dead = new Map<string, number>();
  private myPeer = '';
  private disposed = false;
  private joining = false;
  private retryAt = 0;
  private dirty = true;
  private dirtyAckOnly = false;
  private flushing = false;
  private lastFlushAt = 0;
  private lastSent = '';
  private warned = false;

  constructor(deps: BridgeDeps, code: string) {
    this.deps = deps;
    this.code = code;
    this.join();
  }

  get linkCount(): number {
    return this.links.size;
  }

  get joined(): boolean {
    return !!this.named;
  }

  private join(): void {
    if (this.joining || this.named || this.disposed) return;
    this.joining = true;
    this.deps.api.join(namedRoomFor(this.code)).then((nr) => {
      this.joining = false;
      if (this.disposed) { void nr.leave().catch(() => {}); return; }
      this.named = nr;
      this.unsub = nr.onPeers((c) => this.onPeers(c), (e) => {
        this.deps.log(`room ${this.code}: named room ended (${e.code})`);
        this.unsub = null;
        this.named = null;
        this.retryAt = performance.now() + 3000;
      });
      this.dirty = true;
    }, (e: { code?: string }) => {
      this.joining = false;
      this.retryAt = performance.now() + 3000;
      this.deps.log(`room ${this.code}: join failed (${e?.code ?? e})`);
    });
  }

  private onPeers(c: PeersChange): void {
    const now = performance.now();
    for (const p of c.peers) if (p.isMe && p.sameTab) this.myPeer = p.peer;
    for (const p of c.joined) this.onPresence(p);
    for (const p of c.updated) this.onPresence(p);
    for (const p of c.left) {
      const l = this.links.get(p.peer);
      if (l && !l.goneAt) l.goneAt = now;
    }
  }

  private onPresence(p: RoomPeer): void {
    if (p.isMe && p.sameTab) return;
    const pp = asRecord(p.presence?.pp);
    if (!pp || pp.v !== TRANSPORT_V || pp.r !== 'c' || pp.c !== this.code || pp.ep !== this.deps.epoch) return;
    if (this.myPeer && pp.h !== this.myPeer) return;
    const cn = pp.cn;
    if (typeof cn !== 'number' || !Number.isInteger(cn) || cn <= 0 || cn > 0x7fffffff) return;
    if (typeof pp.pk !== 'string' || pp.pk.length > 200) return;
    if (this.dead.get(p.peer) === cn) return;
    let link = this.links.get(p.peer);
    if (link && link.cn !== cn) {
      this.kill(link);
      link = undefined;
    }
    if (!link) {
      if (this.links.size >= MAX_LINKS) return;
      link = new PeerLink(this, this.deps, p.peer, cn, pp.pk);
      this.links.set(p.peer, link);
    }
    link.goneAt = 0;
    if (typeof pp.d === 'string') link.receive(pp.d);
  }

  private kill(link: PeerLink): void {
    link.terminate();
    this.links.delete(link.peer);
    this.dead.set(link.peer, link.cn);
    this.dirty = true;
  }

  markDirty(ackOnly = false): void {
    if (ackOnly) this.dirtyAckOnly = true;
    else this.dirty = true;
  }

  afterTick(now: number): void {
    if (!this.named && !this.joining && now >= this.retryAt) this.join();
    for (const link of [...this.links.values()]) {
      if (link.failed || (link.goneAt && now - link.goneAt > LINK_GRACE_MS) || link.outBytes > MAX_OUTBOX_BYTES) {
        this.deps.log(`room ${this.code}: drop link ${link.peer} (${link.failed ? 'key' : link.goneAt ? 'gone' : 'backlog'})`);
        this.kill(link);
      }
    }
    const due = this.dirty || (this.dirtyAckOnly && now - this.lastFlushAt >= ACK_ONLY_MIN_MS);
    if (due && !this.flushing && this.named) void this.flush(now);
  }

  private async flush(now: number): Promise<void> {
    const named = this.named!;
    this.flushing = true;
    this.dirty = false;
    this.dirtyAckOnly = false;
    this.lastFlushAt = now;
    try {
      const live = [...this.links.values()].filter((l) => l.chan);
      const fixed = 160 + this.deps.keys.pub.length + this.code.length;
      let per = live.length ? Math.floor((PRESENCE_LIMIT - fixed) / live.length) : 0;
      for (let attempt = 0; attempt < 4; attempt++) {
        const sealed = await Promise.all(live.map((l) => l.sealFor(per, now)));
        const ch: Record<string, string> = {};
        live.forEach((l, i) => { const s = sealed[i]; if (s) ch[l.peer] = s; });
        const pp = { v: TRANSPORT_V, r: 'h', c: this.code, ep: this.deps.epoch, pk: this.deps.keys.pub, ch };
        if (jsonBytes({ pp }) <= PRESENCE_LIMIT) {
          const json = JSON.stringify(pp);
          if (json !== this.lastSent) {
            this.lastSent = json;
            await named.presence({ pp });
          }
          return;
        }
        per = Math.floor(per * 0.7);
      }
      if (!this.warned) { this.warned = true; this.deps.log(`room ${this.code}: presence over budget`); }
    } catch (e) {
      this.dirty = true;
      if (!this.warned) { this.warned = true; this.deps.log(`room ${this.code}: presence failed (${(e as { code?: string })?.code ?? e})`); }
    } finally {
      this.flushing = false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const l of this.links.values()) l.terminate();
    this.links.clear();
    this.unsub?.();
    const nr = this.named;
    this.named = null;
    if (nr) void nr.leave().catch(() => {});
  }
}

/** 一位遠端玩家：在 Lobby 眼中是一條普通的 ClientLink */
class PeerLink implements ClientLink {
  readonly peer: string;
  readonly cn: number;
  chan: SealedChannel | null = null;
  failed = false;
  goneAt = 0;
  outBytes = 0;
  private room: ServedRoom;
  private handlers: ConnectionHandlers | null = null;
  private serverClosed = false;
  private terminated = false;
  private outbox: { seq: number; text: string; bytes: number }[] = [];
  private nextSeq = 1;
  private lastIn = 0;
  private lastInput = 0;
  private snap: Uint8Array | null = null;
  private snapSerial = 0;
  private snapAt = 0;
  private lastD = '';
  private pendingD: string | null = null;
  private rx: Promise<void> = Promise.resolve();
  private sig = '';
  private sealed = '';

  constructor(room: ServedRoom, deps: BridgeDeps, peer: string, cn: number, pk: string) {
    this.room = room;
    this.peer = peer;
    this.cn = cn;
    deriveChannel(deps.keys, pk).then((chan) => {
      if (this.terminated) return;
      if (!chan) { this.failed = true; return; }
      this.chan = chan;
      this.handlers = deps.lobby.connect(this);
      room.markDirty();
      const d = this.pendingD;
      this.pendingD = null;
      if (d) { this.lastD = ''; this.receive(d); }
    }, () => { this.failed = true; });
  }

  // ── ClientLink（Lobby/Room 呼叫）──
  sendJson(m: ServerMessage): void {
    if (this.terminated) return;
    const text = JSON.stringify(m);
    const bytes = utf8Len(text);
    this.outbox.push({ seq: this.nextSeq++, text, bytes });
    this.outBytes += bytes;
    this.room.markDirty();
  }

  sendBinary(d: Uint8Array): void {
    if (this.terminated) return;
    this.snap = d.slice();
    this.snapSerial++;
    this.snapAt = performance.now();
    this.room.markDirty();
  }

  bufferedAmount(): number {
    return this.outBytes;
  }

  close(): void {
    // Lobby 關閉這條連線（版本不符、速率超限、被新連線取代）：不再收訊息，但還沒送出的訊息照送
    this.serverClosed = true;
  }

  // ── 收到遠端玩家的 presence ──
  receive(d: string): void {
    if (this.terminated || d === this.lastD) return;
    this.lastD = d;
    const chan = this.chan;
    if (!chan) { this.pendingD = d; return; }
    this.rx = this.rx.then(async () => {
      const pt = await chan.open(d, aadClientToHost(this.cn));
      if (!pt || this.terminated) return;
      const pkt = decodeClientPacket(pt);
      if (pkt) this.process(pkt);
    });
  }

  private process(pkt: ClientPacket): void {
    let acked = false;
    while (this.outbox.length && this.outbox[0].seq <= pkt.ackIn) {
      this.outBytes -= this.outbox[0].bytes;
      this.outbox.shift();
      acked = true;
    }
    if (acked) this.room.markDirty(true);
    const h = this.handlers;
    if (!h || this.serverClosed) return;
    let advanced = false;
    for (let i = 0; i < pkt.msgs.length; i++) {
      const seq = pkt.firstSeq + i;
      if (seq !== this.lastIn + 1) continue;
      this.lastIn = seq;
      advanced = true;
      h.onText(pkt.msgs[i]);
      if (this.serverClosed || this.terminated) return;
    }
    for (let i = 0; i < pkt.inputs.length; i++) {
      const idx = pkt.firstInput + i;
      if (idx <= this.lastInput) continue;
      this.lastInput = idx;
      h.onBinary(pkt.inputs[i]);
    }
    if (advanced) this.room.markDirty(true);
  }

  /** 依預算（base64 字元數）組出這位玩家的加密封包；內容沒變就沿用上一次的密文 */
  async sealFor(budget: number, now: number): Promise<string | null> {
    const chan = this.chan;
    if (!chan || this.terminated) return null;
    let snap = this.snap && now - this.snapAt < SNAP_FRESH_MS ? this.snap : null;
    const maxPlain = Math.floor(((budget - 40 - this.peer.length) * 3) / 4) - 28;
    let used = 18 + (snap ? snap.length : 0);
    let count = 0;
    for (const m of this.outbox) {
      if (count >= 255) break;
      if (count > 0 && used + 2 + m.bytes > maxPlain) break;
      used += 2 + m.bytes;
      count++;
    }
    if (count === 1 && used > maxPlain) snap = null; // 一則大訊息：這次先不附快照
    const first = this.outbox[0]?.seq ?? 0;
    const sig = `${this.lastIn}|${first}|${count}|${snap ? this.snapSerial : 0}`;
    if (sig === this.sig && this.sealed) return this.sealed;
    const pkt = encodeHostPacket({ cn: this.cn, ackIn: this.lastIn, firstSeq: first, msgs: this.outbox.slice(0, count).map((m) => m.text), snap });
    const sealed = await chan.seal(pkt, aadHostToClient(this.cn));
    this.sig = sig;
    this.sealed = sealed;
    return sealed;
  }

  terminate(): void {
    if (this.terminated) return;
    this.terminated = true;
    this.outbox = [];
    this.outBytes = 0;
    const h = this.handlers;
    this.handlers = null;
    h?.onClose();
  }
}
