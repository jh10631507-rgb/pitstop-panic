/**
 * 網頁版（不用登入）的 room 能力：用公開 MQTT broker ＋ WebRTC 做出與 claude.ai `room` 能力相同的介面（RoomApi），
 * 讓同一套多人連線程式碼（meshHost／meshClient／meshRemote）不用改就能在一般網站上跑（D-033）。
 *
 * - 找房間、上線心跳、WebRTC 配對：MQTT 主題 `<ns>/r/<房間>`、`<ns>/s/<peer>`。
 * - 同一個遊戲房間（named room）裡的玩家之間建立 WebRTC 資料通道，presence 直接傳；
 *   通道還沒建好或建不起來（部分行動網路的 NAT）時，改由 MQTT 轉送。
 * - presence 帶傳送者序號，舊的一律丟掉（兩條路徑同時送也不會倒退）。
 * - 內容本來就由上層端對端加密；這一層只負責送達。公開 broker 上的訊息沒有簽章，刻意攻擊的人可以干擾連線。
 */
import type { RoomApi, NamedRoom, RoomPeer, PeersChange, RoomError, Unsubscribe } from './roomApi.ts';
import { MqttClient } from './mqtt.ts';

export interface WebRoomOptions {
  /** MQTT over WebSocket 位址（全部都連，任一個能用就行） */
  brokers: string[];
  /** 主題前綴（區分不同網站部署） */
  namespace: string;
  iceServers?: RTCIceServer[];
  /** false：不使用 WebRTC，全部走 MQTT（測試或不支援的環境） */
  webrtc?: boolean;
  log?: (msg: string) => void;
  peer?: string;
}

export interface WebRoomStats {
  presenceCalls: number;
  maxBytes: number;
  rejects: number;
  mqttSent: number;
  mqttRecv: number;
  dcSent: number;
  dcRecv: number;
  dcOpen: number;
  mqttConnected: number;
}

interface PeerState {
  presence: Record<string, unknown>;
  seq: number;
  updatedAt: number;
  heardAt: number;
}

interface Listener {
  fn: (c: PeersChange) => void;
  err?: (e: RoomError) => void;
  first: boolean;
}

const LIMIT = 4096;
const SEND_INTERVAL_MS = 33;
const HEARTBEAT_MS = 2000;
const PEER_TIMEOUT_MS = 7000;
const RTC_OPEN_TIMEOUT_MS = 12_000;
const RTC_RETRY_MS = 15_000;
const RTC_MAX_TRIES = 4;
const NAME_RE = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
const LOBBY = 'lobby';
const enc = new TextEncoder();
const dec = new TextDecoder();

function randomLabel(n = 12): string {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => 'abcdefghijklmnopqrstuvwxyz0123456789'[b % 36]).join('');
}

function now(): number {
  return Date.now();
}

/**
 * 每幀最多一次：有 requestAnimationFrame 時跟著畫面走；同時排一個 50 ms 的計時器當備援，
 * 因為有些環境（內嵌瀏覽器的背景分頁）不畫畫面也不觸發 requestAnimationFrame，但頁面狀態仍是 visible。
 */
function nextFrame(fn: () => void): void {
  let done = false;
  const run = () => { if (!done) { done = true; fn(); } };
  const raf = (globalThis as { requestAnimationFrame?: (cb: () => void) => number }).requestAnimationFrame;
  const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  if (raf && !hidden) raf(run);
  setTimeout(run, raf && !hidden ? 50 : 16);
}

class Channel {
  readonly name: string;
  readonly key: string;
  mine: Record<string, unknown> = {};
  /** 傳送者序號：從目前時間起算，離開後再加入同一個房間時也一定比舊的大 */
  seq = now();
  peers = new Map<string, PeerState>();
  listeners = new Set<Listener>();
  joined = new Set<string>();
  left = new Set<string>();
  updated = new Set<string>();
  snapshot: readonly RoomPeer[] = Object.freeze([]);
  snapshotDirty = true;
  deliverScheduled = false;
  sendTimer: ReturnType<typeof setTimeout> | null = null;
  lastSendAt = 0;
  lastMqttAt = 0;
  lastQueryReply = 0;
  myUpdatedAt = now();
  active = true;
  private hub: WebHub;

  constructor(hub: WebHub, name: string) {
    this.hub = hub;
    this.name = name;
    this.key = name || LOBBY;
  }

  get isLobby(): boolean {
    return this.name === '';
  }

  peerObj(label: string, presence: Record<string, unknown>, updatedAt: number): RoomPeer {
    const isMe = label === this.hub.me;
    return Object.freeze({ peer: label, by: null, isMe, sameTab: isMe, kind: 'viewer', guest: false, presence: Object.freeze(presence), updatedAt });
  }

  getPeers(): readonly RoomPeer[] {
    if (!this.snapshotDirty) return this.snapshot;
    const list: RoomPeer[] = [this.peerObj(this.hub.me, this.mine, this.myUpdatedAt)];
    for (const [label, st] of this.peers) list.push(this.peerObj(label, st.presence, st.updatedAt));
    this.snapshot = Object.freeze(list);
    this.snapshotDirty = false;
    return this.snapshot;
  }

  scheduleDeliver(): void {
    if (this.deliverScheduled || !this.active) return;
    this.deliverScheduled = true;
    nextFrame(() => {
      this.deliverScheduled = false;
      if (!this.active) return;
      const peers = this.getPeers();
      const byLabel = new Map(peers.map((p) => [p.peer, p]));
      const joined = [...this.joined].map((l) => byLabel.get(l)).filter(Boolean) as RoomPeer[];
      const updated = [...this.updated].filter((l) => !this.joined.has(l)).map((l) => byLabel.get(l)).filter(Boolean) as RoomPeer[];
      const left = [...this.left].map((l) => this.peerObj(l, {}, now()));
      this.joined.clear();
      this.updated.clear();
      this.left.clear();
      for (const li of [...this.listeners]) {
        try {
          if (li.first) {
            li.first = false;
            li.fn(Object.freeze({ peers, joined: peers, left: [], updated: [] }));
          } else if (joined.length || updated.length || left.length) {
            li.fn(Object.freeze({ peers, joined, left, updated }));
          }
        } catch (e) {
          this.hub.log(`onPeers handler threw: ${e}`);
        }
      }
    });
  }

  presence(patch: Record<string, unknown>): Promise<void> {
    this.hub.stats.presenceCalls++;
    if (!this.active) return Promise.reject({ code: 'invalid_argument', message: 'room was left' });
    if (!patch || typeof patch !== 'object') return Promise.reject({ code: 'invalid_argument', message: 'patch must be an object' });
    const next: Record<string, unknown> = { ...this.mine };
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) delete next[k];
      else next[k] = v;
    }
    let json: string;
    try { json = JSON.stringify(next); } catch { return Promise.reject({ code: 'invalid_argument', message: 'not JSON' }); }
    const bytes = enc.encode(json).length;
    if (bytes > LIMIT) {
      this.hub.stats.rejects++;
      return Promise.reject({ code: 'invalid_argument', message: `presence is ${bytes} bytes, limit ${LIMIT}` });
    }
    this.hub.stats.maxBytes = Math.max(this.hub.stats.maxBytes, bytes);
    this.mine = JSON.parse(json) as Record<string, unknown>;
    this.myUpdatedAt = now();
    this.snapshotDirty = true;
    this.updated.add(this.hub.me);
    this.scheduleDeliver();
    this.scheduleSend();
    return Promise.resolve();
  }

  scheduleSend(): void {
    if (this.sendTimer || !this.active) return;
    const wait = Math.max(0, this.lastSendAt + SEND_INTERVAL_MS - now());
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      if (!this.active) return;
      this.lastSendAt = now();
      this.seq++;
      this.hub.sendPresence(this, false);
    }, wait);
  }

  /** 收到別人的 presence（MQTT 或 WebRTC） */
  onPresence(from: string, seq: number, presence: Record<string, unknown>): void {
    const t = now();
    const st = this.peers.get(from);
    if (st && seq <= st.seq) { st.heardAt = t; return; }
    if (!st) {
      this.peers.set(from, { presence, seq, updatedAt: t, heardAt: t });
      this.joined.add(from);
      this.left.delete(from);
      this.hub.onPeerJoined(this, from);
    } else {
      st.presence = presence;
      st.seq = seq;
      st.updatedAt = t;
      st.heardAt = t;
      this.updated.add(from);
    }
    this.snapshotDirty = true;
    this.scheduleDeliver();
  }

  heard(from: string): void {
    const st = this.peers.get(from);
    if (st) st.heardAt = now();
  }

  removePeer(from: string): void {
    if (!this.peers.delete(from)) return;
    this.left.add(from);
    this.joined.delete(from);
    this.snapshotDirty = true;
    this.scheduleDeliver();
    this.hub.onPeerLeft(this, from);
  }

  expire(t: number): void {
    for (const [label, st] of [...this.peers]) if (t - st.heardAt > PEER_TIMEOUT_MS) this.removePeer(label);
  }

  api(): NamedRoom {
    const ch = this;
    return Object.freeze({
      name: ch.name,
      presence: (patch: Record<string, unknown>) => ch.presence(patch),
      peers: () => ch.getPeers(),
      onPeers: (fn: (c: PeersChange) => void, err?: (e: RoomError) => void): Unsubscribe => {
        if (typeof fn !== 'function') throw new TypeError('handler must be a function');
        const li: Listener = { fn, err, first: true };
        ch.listeners.add(li);
        ch.scheduleDeliver();
        return () => { ch.listeners.delete(li); };
      },
      connected: () => ch.hub.connected,
      onConnection: (fn: (c: boolean) => void, err?: (e: RoomError) => void): Unsubscribe => ch.hub.onConnection(fn, err),
      leave: () => ch.hub.leave(ch.name),
    });
  }
}

/** 兩個頁面之間的 WebRTC 資料通道（只在同一個遊戲房間時建立） */
class RtcLink {
  readonly remote: string;
  readonly initiator: boolean;
  open = false;
  dead = false;
  tries = 0;
  private hub: WebHub;
  private pc: RTCPeerConnection | null = null;
  private dc: RTCDataChannel | null = null;
  private nonce = '';
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(hub: WebHub, remote: string) {
    this.hub = hub;
    this.remote = remote;
    this.initiator = hub.me < remote;
    if (this.initiator) void this.offer();
  }

  private makePc(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: this.hub.iceServers });
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc) return;
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.fail('pc ' + pc.connectionState);
    };
    return pc;
  }

  private setupDc(dc: RTCDataChannel): void {
    this.dc = dc;
    dc.onopen = () => {
      if (dc !== this.dc) return;
      this.open = true;
      this.tries = 0;
      if (this.openTimer) { clearTimeout(this.openTimer); this.openTimer = null; }
      this.hub.log(`webrtc open ${this.remote}`);
      this.hub.onLinkOpen(this.remote);
    };
    dc.onclose = () => { if (dc === this.dc) this.fail('dc closed'); };
    dc.onmessage = (ev: MessageEvent) => {
      if (typeof ev.data === 'string') this.hub.onDcMessage(this.remote, ev.data);
    };
  }

  private armTimeout(): void {
    if (this.openTimer) clearTimeout(this.openTimer);
    this.openTimer = setTimeout(() => { if (!this.open) this.fail('timeout'); }, RTC_OPEN_TIMEOUT_MS);
  }

  private async gathered(pc: RTCPeerConnection): Promise<void> {
    if (pc.iceGatheringState === 'complete') return;
    await new Promise<void>((resolve) => {
      const t = setTimeout(resolve, 2500);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(t); resolve(); }
      });
    });
  }

  private async offer(): Promise<void> {
    if (this.dead) return;
    this.tries++;
    this.closePc();
    const pc = this.makePc();
    this.pc = pc;
    this.nonce = randomLabel(8);
    this.setupDc(pc.createDataChannel('pp', { ordered: false, maxRetransmits: 2 }));
    this.armTimeout();
    try {
      await pc.setLocalDescription(await pc.createOffer());
      await this.gathered(pc);
      if (pc !== this.pc) return;
      this.hub.signal(this.remote, { k: 'o', n: this.nonce, sdp: pc.localDescription?.sdp ?? '' });
    } catch (e) {
      this.fail(`offer ${e}`);
    }
  }

  async onSignal(m: { k: string; n?: string; sdp?: string }): Promise<void> {
    if (this.dead || typeof m.sdp !== 'string' || typeof m.n !== 'string') return;
    if (m.k === 'o' && !this.initiator) {
      if (m.n === this.nonce && this.pc) return; // 重複收到
      this.closePc();
      this.nonce = m.n;
      const pc = this.makePc();
      this.pc = pc;
      pc.ondatachannel = (ev) => { if (pc === this.pc) this.setupDc(ev.channel); };
      this.armTimeout();
      try {
        await pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
        await pc.setLocalDescription(await pc.createAnswer());
        await this.gathered(pc);
        if (pc !== this.pc) return;
        this.hub.signal(this.remote, { k: 'a', n: this.nonce, sdp: pc.localDescription?.sdp ?? '' });
      } catch (e) {
        this.fail(`answer ${e}`);
      }
    } else if (m.k === 'a' && this.initiator && m.n === this.nonce && this.pc && this.pc.signalingState === 'have-local-offer') {
      try {
        await this.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
      } catch (e) {
        this.fail(`set answer ${e}`);
      }
    }
  }

  send(text: string): boolean {
    const dc = this.dc;
    if (!this.open || !dc || dc.readyState !== 'open') return false;
    if (dc.bufferedAmount > 256 * 1024) return false;
    try { dc.send(text); return true; } catch { return false; }
  }

  private fail(why: string): void {
    const wasOpen = this.open;
    this.open = false;
    this.closePc();
    if (this.dead) return;
    this.hub.log(`webrtc ${this.remote}: ${why}`);
    if (wasOpen) this.hub.onLinkClosed(this.remote);
    // 由發起方重試；回應方等新的 offer
    if (this.initiator && this.tries < RTC_MAX_TRIES && !this.retryTimer) {
      this.retryTimer = setTimeout(() => { this.retryTimer = null; void this.offer(); }, RTC_RETRY_MS);
    }
  }

  private closePc(): void {
    if (this.openTimer) { clearTimeout(this.openTimer); this.openTimer = null; }
    const dc = this.dc, pc = this.pc;
    this.dc = null;
    this.pc = null;
    try { dc?.close(); } catch { /* 忽略 */ }
    try { pc?.close(); } catch { /* 忽略 */ }
  }

  close(): void {
    this.dead = true;
    this.open = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.closePc();
  }
}

class WebHub {
  readonly me: string;
  readonly ns: string;
  readonly iceServers: RTCIceServer[];
  readonly webrtc: boolean;
  readonly stats: WebRoomStats = { presenceCalls: 0, maxBytes: 0, rejects: 0, mqttSent: 0, mqttRecv: 0, dcSent: 0, dcRecv: 0, dcOpen: 0, mqttConnected: 0 };
  readonly log: (msg: string) => void;
  channels = new Map<string, Channel>();
  links = new Map<string, RtcLink>();
  private clients: MqttClient[] = [];
  private connListeners = new Set<(c: boolean) => void>();
  private seenSignals = new Map<string, number>();
  private wasConnected = false;
  private timer: ReturnType<typeof setInterval>;

  constructor(opts: WebRoomOptions) {
    this.me = opts.peer ?? randomLabel();
    this.ns = opts.namespace.replace(/[^A-Za-z0-9_\-/]/g, '');
    this.iceServers = opts.iceServers ?? [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
    this.webrtc = opts.webrtc !== false && typeof RTCPeerConnection !== 'undefined';
    this.log = opts.log ?? (() => {});
    this.channels.set('', new Channel(this, ''));
    for (const url of opts.brokers) {
      const c = new MqttClient({ url, clientId: `pp${this.me}${randomLabel(6)}`.slice(0, 23), log: this.log });
      c.onMessage = (topic, payload) => this.onMqtt(topic, payload);
      c.onStatus = () => this.onMqttStatus();
      c.subscribe(this.topicSignal(this.me));
      c.subscribe(this.topicRoom(LOBBY));
      this.clients.push(c);
    }
    this.timer = setInterval(() => this.housekeeping(), 1000);
    if (typeof addEventListener === 'function') {
      addEventListener('pagehide', () => {
        for (const ch of this.channels.values()) this.publishRoom(ch, { k: 'b', f: this.me });
      });
    }
  }

  get connected(): boolean {
    return this.clients.some((c) => c.connected);
  }

  topicRoom(key: string): string { return `${this.ns}/r/${key}`; }
  topicSignal(peer: string): string { return `${this.ns}/s/${peer}`; }

  onConnection(fn: (c: boolean) => void, _err?: (e: RoomError) => void): Unsubscribe {
    this.connListeners.add(fn);
    setTimeout(() => { if (this.connListeners.has(fn)) fn(this.connected); }, 0);
    return () => { this.connListeners.delete(fn); };
  }

  private onMqttStatus(): void {
    const c = this.connected;
    this.stats.mqttConnected = this.clients.filter((x) => x.connected).length;
    if (c && !this.wasConnected) {
      // 剛連上（或重連）：問一下每個房間裡有誰，順便宣告自己
      for (const ch of this.channels.values()) {
        this.publishRoom(ch, { k: 'q', f: this.me });
        if (Object.keys(ch.mine).length || !ch.isLobby) this.sendPresence(ch, true);
      }
    }
    if (c !== this.wasConnected) {
      this.wasConnected = c;
      for (const fn of [...this.connListeners]) { try { fn(c); } catch { /* 忽略 */ } }
    }
  }

  private publishRoom(ch: Channel, msg: Record<string, unknown>): void {
    const text = JSON.stringify(msg);
    let sent = false;
    for (const c of this.clients) if (c.publish(this.topicRoom(ch.key), text)) sent = true;
    if (sent) this.stats.mqttSent++;
  }

  /** 送出自己的 presence：有 WebRTC 通道的直接送，其餘（或大廳、心跳）走 MQTT */
  sendPresence(ch: Channel, heartbeat: boolean): void {
    let needMqtt = ch.isLobby || heartbeat;
    if (!needMqtt) {
      const text = JSON.stringify({ r: ch.name, s: ch.seq, p: ch.mine });
      for (const label of ch.peers.keys()) {
        const link = this.links.get(label);
        if (link && link.send(text)) this.stats.dcSent++;
        else needMqtt = true;
      }
      if (ch.peers.size === 0) needMqtt = true;
    }
    if (needMqtt) {
      ch.lastMqttAt = now();
      this.publishRoom(ch, { k: 'p', f: this.me, s: ch.seq, p: ch.mine });
    }
  }

  signal(to: string, msg: Record<string, unknown>): void {
    const text = JSON.stringify({ ...msg, f: this.me });
    for (const c of this.clients) c.publish(this.topicSignal(to), text);
    this.stats.mqttSent++;
  }

  private onMqtt(topic: string, payload: Uint8Array): void {
    let m: Record<string, unknown>;
    try { m = JSON.parse(dec.decode(payload)) as Record<string, unknown>; } catch { return; }
    if (!m || typeof m !== 'object' || typeof m.f !== 'string' || m.f === this.me || m.f.length > 40) return;
    this.stats.mqttRecv++;
    const from = m.f;
    if (topic === this.topicSignal(this.me)) {
      const id = `${from}|${m.k}|${m.n}`;
      if (this.seenSignals.has(id)) return;
      this.seenSignals.set(id, now());
      if (!this.webrtc) return;
      let link = this.links.get(from);
      // 對方可能比我們早看到彼此：只要自己在任何遊戲房間裡就接受 offer
      if (!link && m.k === 'o' && this.inNamedRoom()) link = this.ensureLink(from);
      void link?.onSignal(m as { k: string; n?: string; sdp?: string });
      return;
    }
    const prefix = `${this.ns}/r/`;
    if (!topic.startsWith(prefix)) return;
    const key = topic.slice(prefix.length);
    const ch = this.channels.get(key === LOBBY ? '' : key);
    if (!ch || !ch.active) return;
    if (m.k === 'p' && typeof m.s === 'number' && m.p && typeof m.p === 'object') {
      ch.onPresence(from, m.s, m.p as Record<string, unknown>);
    } else if (m.k === 'q') {
      ch.heard(from);
      // 有人剛進來：回送自己的狀態（限速）
      if ((Object.keys(ch.mine).length || !ch.isLobby) && now() - ch.lastQueryReply > 400) {
        ch.lastQueryReply = now();
        this.sendPresence(ch, true);
      }
    } else if (m.k === 'b') {
      ch.removePeer(from);
    }
  }

  onDcMessage(from: string, text: string): void {
    let m: Record<string, unknown>;
    try { m = JSON.parse(text) as Record<string, unknown>; } catch { return; }
    this.stats.dcRecv++;
    if (typeof m.r !== 'string') return;
    const ch = this.channels.get(m.r);
    if (!ch || !ch.active) return;
    if (m.k === 'b') { ch.removePeer(from); return; }
    if (typeof m.s === 'number' && m.p && typeof m.p === 'object') ch.onPresence(from, m.s, m.p as Record<string, unknown>);
  }

  private inNamedRoom(): boolean {
    for (const ch of this.channels.values()) if (!ch.isLobby && ch.active) return true;
    return false;
  }

  private sharesNamedRoom(label: string): boolean {
    for (const ch of this.channels.values()) if (!ch.isLobby && ch.active && ch.peers.has(label)) return true;
    return false;
  }

  private ensureLink(label: string): RtcLink | undefined {
    let link = this.links.get(label);
    if (!link || link.dead) {
      if (this.links.size >= 8) return undefined;
      link = new RtcLink(this, label);
      this.links.set(label, link);
    }
    return link;
  }

  onPeerJoined(ch: Channel, label: string): void {
    if (!ch.isLobby && this.webrtc) this.ensureLink(label);
  }

  onPeerLeft(ch: Channel, label: string): void {
    if (ch.isLobby) return;
    if (!this.sharesNamedRoom(label)) {
      const link = this.links.get(label);
      if (link) { link.close(); this.links.delete(label); this.stats.dcOpen = [...this.links.values()].filter((l) => l.open).length; }
    }
  }

  onLinkOpen(_label: string): void {
    this.stats.dcOpen = [...this.links.values()].filter((l) => l.open).length;
    // 通道剛建好：馬上把最新狀態送過去
    for (const ch of this.channels.values()) if (!ch.isLobby && ch.active) this.sendPresence(ch, false);
  }

  onLinkClosed(_label: string): void {
    this.stats.dcOpen = [...this.links.values()].filter((l) => l.open).length;
  }

  private housekeeping(): void {
    const t = now();
    for (const ch of this.channels.values()) {
      if (!ch.active) continue;
      ch.expire(t);
      const hasState = Object.keys(ch.mine).length > 0 || !ch.isLobby;
      if (hasState && t - ch.lastMqttAt >= HEARTBEAT_MS) this.sendPresence(ch, true);
    }
    for (const [id, at] of this.seenSignals) if (t - at > 60_000) this.seenSignals.delete(id);
  }

  join(name: string): Promise<NamedRoom> {
    if (typeof name !== 'string' || !NAME_RE.test(name) || name === LOBBY) return Promise.reject({ code: 'invalid_argument', message: 'room name' });
    let ch = this.channels.get(name);
    if (!ch || !ch.active) {
      ch = new Channel(this, name);
      this.channels.set(name, ch);
      for (const c of this.clients) c.subscribe(this.topicRoom(name));
      this.publishRoom(ch, { k: 'q', f: this.me });
      this.sendPresence(ch, true);
    }
    const api = ch.api();
    if (this.connected) return Promise.resolve(api);
    return new Promise((resolve, reject) => {
      const t0 = now();
      const poll = setInterval(() => {
        if (this.connected) { clearInterval(poll); resolve(api); }
        else if (now() - t0 > 10_000) { clearInterval(poll); reject({ code: 'upstream_error', message: 'no broker' }); }
      }, 100);
    });
  }

  leave(name: string): Promise<void> {
    const ch = this.channels.get(name);
    if (!ch || !name) return Promise.resolve();
    this.publishRoom(ch, { k: 'b', f: this.me });
    const bye = JSON.stringify({ r: name, k: 'b' });
    for (const label of ch.peers.keys()) this.links.get(label)?.send(bye);
    ch.active = false;
    if (ch.sendTimer) clearTimeout(ch.sendTimer);
    this.channels.delete(name);
    for (const c of this.clients) c.unsubscribe(this.topicRoom(name));
    for (const label of [...this.links.keys()]) {
      if (!this.sharesNamedRoom(label)) { this.links.get(label)?.close(); this.links.delete(label); }
    }
    return Promise.resolve();
  }

  close(): void {
    clearInterval(this.timer);
    for (const ch of this.channels.values()) { this.publishRoom(ch, { k: 'b', f: this.me }); ch.active = false; }
    for (const l of this.links.values()) l.close();
    this.links.clear();
    setTimeout(() => { for (const c of this.clients) c.close(); }, 50);
  }
}

export interface WebRoomApi extends RoomApi {
  readonly me: string;
  readonly stats: WebRoomStats;
  close(): void;
}

export function createWebRoomApi(opts: WebRoomOptions): WebRoomApi {
  const hub = new WebHub(opts);
  const lobby = hub.channels.get('')!.api();
  return {
    me: hub.me,
    stats: hub.stats,
    presence: lobby.presence,
    peers: lobby.peers,
    onPeers: lobby.onPeers,
    connected: lobby.connected,
    onConnection: lobby.onConnection,
    join: (name: string) => hub.join(name),
    close: () => hub.close(),
  };
}

/** 依網站位址產生主題前綴，讓不同部署（本機測試、GitHub Pages）互不干擾 */
export function siteNamespace(origin: string, path: string): string {
  const s = `${origin}${path.replace(/[^/]*$/, '')}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return `ppanic/w1/${h.toString(36)}`;
}
