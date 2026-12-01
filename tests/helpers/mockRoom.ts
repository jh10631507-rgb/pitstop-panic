/**
 * 測試用：模擬 claude.ai artifact 的 `room` 能力（只有 presence 部分），用 BroadcastChannel 串起
 * 同一個瀏覽器（或同一個 Node 程序）裡的多個「頁面」。盡量照平台文件的行為：
 * - presence 合併、最新值覆蓋、約 30 次/秒合併送出、合併後超過 4 KiB 會被拒絕（invalid_argument）
 * - onPeers 每「幀」最多一次，附上 joined/left/updated；第一次把目前的人（含自己）當成 joined
 * - 有網路延遲（可設定），同一個傳送者的訊息不會亂序
 * - 每個 named room 各自一份 presence；離開或頁面消失（心跳逾時）時別人會看到 left
 */
import type { RoomApi, NamedRoom, RoomPeer, PeersChange, RoomError } from '../../client/net/roomApi.ts';

export interface MockRoomOptions {
  channel?: string;
  /** 單程延遲（毫秒） */
  latencyMs?: number;
  /** 延遲抖動（毫秒，0..jitter 的均勻分布） */
  jitterMs?: number;
  /** onPeers 的批次間隔（模擬 requestAnimationFrame） */
  frameMs?: number;
  /** 指定 peer 標籤（預設隨機） */
  peer?: string;
}

export interface MockRoomStats {
  presenceCalls: number;
  sends: number;
  maxBytes: number;
  rejects: number;
}

interface PeerState {
  presence: Record<string, unknown>;
  json: string;
  updatedAt: number;
  heardAt: number;
}

interface Wire {
  k: 'p' | 'q' | 'bye';
  room: string;
  from: string;
  presence?: Record<string, unknown>;
}

const LIMIT = 4096;
const SEND_INTERVAL_MS = 33;
const HEARTBEAT_MS = 1000;
const PEER_TIMEOUT_MS = 3500;
const NAME_RE = /^[a-z0-9][a-z0-9_.-]{0,47}$/;
const enc = new TextEncoder();

class MockChannel {
  readonly name: string;
  mine: Record<string, unknown> = {};
  peers = new Map<string, PeerState>();
  listeners = new Set<{ fn: (c: PeersChange) => void; err?: (e: RoomError) => void; first: boolean }>();
  joined = new Set<string>();
  left = new Set<string>();
  updated = new Set<string>();
  snapshot: readonly RoomPeer[] = Object.freeze([]);
  snapshotDirty = true;
  deliverTimer: ReturnType<typeof setTimeout> | null = null;
  sendTimer: ReturnType<typeof setTimeout> | null = null;
  lastSendAt = 0;
  myUpdatedAt = Date.now();
  active = true;
  private hub: MockHub;

  constructor(hub: MockHub, name: string) {
    this.hub = hub;
    this.name = name;
  }

  peerObj(label: string, presence: Record<string, unknown>, updatedAt: number): RoomPeer {
    const isMe = label === this.hub.me;
    return Object.freeze({ peer: label, by: null, isMe, sameTab: isMe, kind: 'viewer', guest: false, presence: Object.freeze({ ...presence }), updatedAt });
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
    if (this.deliverTimer || !this.active) return;
    this.deliverTimer = setTimeout(() => {
      this.deliverTimer = null;
      if (!this.active) return;
      const peers = this.getPeers();
      const byLabel = new Map(peers.map((p) => [p.peer, p]));
      const joined = [...this.joined].map((l) => byLabel.get(l)).filter(Boolean) as RoomPeer[];
      const updated = [...this.updated].filter((l) => !this.joined.has(l)).map((l) => byLabel.get(l)).filter(Boolean) as RoomPeer[];
      const left = [...this.left].map((l) => this.peerObj(l, {}, Date.now()));
      this.joined.clear();
      this.updated.clear();
      this.left.clear();
      for (const li of this.listeners) {
        if (li.first) {
          li.first = false;
          li.fn(Object.freeze({ peers, joined: peers, left: [], updated: [] }));
        } else if (joined.length || updated.length || left.length) {
          li.fn(Object.freeze({ peers, joined, left, updated }));
        }
      }
    }, this.hub.opts.frameMs);
  }

  presence(patch: Record<string, unknown>): Promise<void> {
    this.hub.stats.presenceCalls++;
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
    this.myUpdatedAt = Date.now();
    this.snapshotDirty = true;
    this.updated.add(this.hub.me);
    this.scheduleDeliver();
    this.scheduleSend();
    return Promise.resolve();
  }

  scheduleSend(): void {
    if (this.sendTimer || !this.active) return;
    const wait = Math.max(0, this.lastSendAt + SEND_INTERVAL_MS - Date.now());
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      if (!this.active) return;
      this.lastSendAt = Date.now();
      this.hub.post({ k: 'p', room: this.name, from: this.hub.me, presence: this.mine });
    }, wait);
  }

  onWire(m: Wire): void {
    const now = Date.now();
    if (m.k === 'q') {
      // 有人剛加入：回送自己的 presence
      this.hub.post({ k: 'p', room: this.name, from: this.hub.me, presence: this.mine });
      return;
    }
    if (m.k === 'bye') {
      if (this.peers.delete(m.from)) { this.left.add(m.from); this.snapshotDirty = true; this.scheduleDeliver(); }
      return;
    }
    const presence = m.presence ?? {};
    const json = JSON.stringify(presence);
    const st = this.peers.get(m.from);
    if (!st) {
      this.peers.set(m.from, { presence, json, updatedAt: now, heardAt: now });
      this.joined.add(m.from);
      this.left.delete(m.from);
    } else {
      st.heardAt = now;
      if (st.json === json) return;
      st.presence = presence;
      st.json = json;
      st.updatedAt = now;
      this.updated.add(m.from);
    }
    this.snapshotDirty = true;
    this.scheduleDeliver();
  }

  expire(now: number): void {
    for (const [label, st] of this.peers) {
      if (now - st.heardAt > PEER_TIMEOUT_MS) {
        this.peers.delete(label);
        this.left.add(label);
        this.snapshotDirty = true;
        this.scheduleDeliver();
      }
    }
  }

  api(): NamedRoom {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const ch = this;
    return Object.freeze({
      name: ch.name,
      presence: (patch: Record<string, unknown>) => ch.presence(patch),
      peers: () => ch.getPeers(),
      onPeers: (fn: (c: PeersChange) => void, err?: (e: RoomError) => void) => {
        const li = { fn, err, first: true };
        ch.listeners.add(li);
        ch.scheduleDeliver();
        return () => { ch.listeners.delete(li); };
      },
      connected: () => ch.active,
      onConnection: (fn: (c: boolean) => void) => {
        setTimeout(() => fn(ch.active), 40);
        return () => {};
      },
      leave: () => ch.hub.leave(ch.name),
    });
  }
}

class MockHub {
  readonly me: string;
  readonly opts: Required<Omit<MockRoomOptions, 'peer'>>;
  readonly stats: MockRoomStats = { presenceCalls: 0, sends: 0, maxBytes: 0, rejects: 0 };
  channels = new Map<string, MockChannel>();
  private bc: BroadcastChannel;
  private lastDeliverAt = 0;
  private hb: ReturnType<typeof setInterval>;
  closed = false;

  constructor(opts: MockRoomOptions) {
    this.me = opts.peer ?? Math.random().toString(36).slice(2, 12);
    this.opts = { channel: opts.channel ?? 'pp-mock-room', latencyMs: opts.latencyMs ?? 40, jitterMs: opts.jitterMs ?? 25, frameMs: opts.frameMs ?? 16 };
    this.bc = new BroadcastChannel(this.opts.channel);
    this.bc.onmessage = (ev: MessageEvent) => {
      const m = ev.data as Wire;
      if (!m || m.from === this.me) return;
      this.channels.get(m.room)?.onWire(m);
    };
    this.channels.set('', new MockChannel(this, ''));
    this.post({ k: 'q', room: '', from: this.me });
    this.hb = setInterval(() => {
      const now = Date.now();
      for (const ch of this.channels.values()) {
        this.post({ k: 'p', room: ch.name, from: this.me, presence: ch.mine });
        ch.expire(now);
      }
    }, HEARTBEAT_MS);
  }

  /** 同一個傳送者的訊息依序到達（延遲 + 抖動，但不亂序） */
  post(m: Wire): void {
    if (this.closed) return;
    this.stats.sends++;
    const now = Date.now();
    const at = Math.max(this.lastDeliverAt, now + this.opts.latencyMs + Math.random() * this.opts.jitterMs);
    this.lastDeliverAt = at;
    const copy = JSON.parse(JSON.stringify(m)) as Wire;
    setTimeout(() => { if (!this.closed) this.bc.postMessage(copy); }, at - now);
  }

  join(name: string): Promise<NamedRoom> {
    if (typeof name !== 'string' || !NAME_RE.test(name)) return Promise.reject({ code: 'invalid_argument', message: 'room name' });
    let ch = this.channels.get(name);
    if (!ch) {
      ch = new MockChannel(this, name);
      this.channels.set(name, ch);
      this.post({ k: 'q', room: name, from: this.me });
    }
    const api = ch.api();
    return new Promise((r) => setTimeout(() => r(api), 20 + this.opts.latencyMs));
  }

  leave(name: string): Promise<void> {
    const ch = this.channels.get(name);
    if (ch && name) {
      ch.active = false;
      this.channels.delete(name);
      this.post({ k: 'bye', room: name, from: this.me });
    }
    return Promise.resolve();
  }

  close(): void {
    for (const ch of this.channels.values()) this.post({ k: 'bye', room: ch.name, from: this.me });
    setTimeout(() => {
      this.closed = true;
      clearInterval(this.hb);
      for (const ch of this.channels.values()) {
        ch.active = false;
        if (ch.deliverTimer) clearTimeout(ch.deliverTimer);
        if (ch.sendTimer) clearTimeout(ch.sendTimer);
      }
      this.bc.close();
    }, this.opts.latencyMs + this.opts.jitterMs + 20);
  }
}

export interface MockRoomApi extends RoomApi {
  readonly me: string;
  readonly stats: MockRoomStats;
  close(): void;
}

export function createMockRoomApi(opts: MockRoomOptions = {}): MockRoomApi {
  const hub = new MockHub(opts);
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
